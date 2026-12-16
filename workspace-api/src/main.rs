use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode as Code},
    response::{IntoResponse, Redirect, Response},
    routing::{get, post, put},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use reqwest::Client;
use rusqlite::{Connection, params};
use serde::Deserialize;
use serde_json::{Value as V, json};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    env,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
type Result<T> = std::result::Result<T, Code>;
type Data = Result<Json<V>>;
type Shared = Arc<App>;
const DENY: Code = Code::FORBIDDEN;
const UP: Code = Code::BAD_GATEWAY;
#[derive(Deserialize)]
struct Project {
    account: u64,
    owner: u64,
    octo: Option<Service>,
    panel: Option<Service>,
}
#[derive(Deserialize)]
struct Service {
    url: String,
    key: String,
    project: String,
}
#[derive(Clone)]
struct Session {
    token: String,
    id: u64,
    login: String,
}
struct App {
    origin: String,
    client: String,
    secret: String,
    http: Client,
    github: String,
    exchange: String,
    projects: HashMap<u64, Project>,
    sessions: Mutex<HashMap<String, (Instant, Session)>>,
    db: Mutex<Connection>,
}
fn var(key: &str) -> String {
    env::var(key).unwrap_or_default()
}
fn random() -> String {
    B64.encode(rand::random::<[u8; 32]>())
}
fn digest(s: &str) -> String {
    B64.encode(Sha256::digest(s))
}
fn cookie<'a>(h: &'a HeaderMap, k: &str) -> Option<&'a str> {
    h.get("cookie")?
        .to_str()
        .ok()?
        .split(';')
        .filter_map(|c| c.trim().split_once('='))
        .find(|(n, _)| *n == k)
        .map(|(_, v)| v)
}
fn bake(k: &str, v: &str, age: u64) -> String {
    format!("{k}={v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age={age}")
}
fn expiry() -> u64 {
    std::time::UNIX_EPOCH.elapsed().unwrap().as_secs()
}
impl App {
    fn ready(&self) -> bool {
        !self.client.is_empty() && !self.secret.is_empty() && !self.projects.is_empty()
    }
    fn callback(&self) -> String {
        format!("{}/api/workspace/callback", self.origin)
    }
    fn session(&self, h: &HeaderMap) -> Result<Session> {
        let mut map = self.sessions.lock().unwrap();
        map.retain(|_, (until, _)| *until > Instant::now());
        map.get(cookie(h, "__Host-acs").unwrap_or_default())
            .map(|v| v.1.clone())
            .ok_or(Code::UNAUTHORIZED)
    }
    fn check(&self, h: &HeaderMap) -> Result<()> {
        if h.get("origin").and_then(|v| v.to_str().ok()) != Some(&self.origin) {
            return Err(DENY);
        }
        Ok(())
    }
    fn roles(&self, repo: u64, user: u64) -> Result<(bool, bool)> {
        let p = self.projects.get(&repo).ok_or(DENY)?;
        if user == p.owner {
            return Ok((true, true));
        }
        self.db.lock().unwrap().query_row("SELECT coalesce(max(ledger),0),coalesce(max(publisher),0) FROM grants WHERE repo=? AND account=? AND owner=? AND user=?",params![repo,p.account,p.owner,user],|r|Ok((r.get(0)?,r.get(1)?))).map_err(|_|Code::INTERNAL_SERVER_ERROR)
    }
}
async fn login(State(a): State<Shared>) -> Result<Response> {
    if !a.ready() {
        return Err(Code::SERVICE_UNAVAILABLE);
    }
    let verifier = random();
    let state = digest(&verifier);
    let mut url = reqwest::Url::parse("https://github.com/login/oauth/authorize").unwrap();
    url.query_pairs_mut()
        .append_pair("client_id", &a.client)
        .append_pair("redirect_uri", &a.callback())
        .append_pair("state", &state)
        .append_pair("code_challenge", &digest(&format!("pkce{verifier}")))
        .append_pair("code_challenge_method", "S256");
    Ok((
        [(
            "set-cookie",
            bake("__Host-flow", &format!("{}.{}", expiry(), verifier), 600),
        )],
        Redirect::to(url.as_str()),
    )
        .into_response())
}
#[derive(Deserialize)]
struct OAuth {
    code: String,
    state: String,
}
async fn callback(
    State(a): State<Shared>,
    h: HeaderMap,
    Query(q): Query<OAuth>,
) -> Result<Response> {
    let (start, v) = cookie(&h, "__Host-flow")
        .and_then(|s| s.split_once('.'))
        .ok_or(DENY)?;
    if !a.ready()
        || expiry().saturating_sub(start.parse().map_err(|_| DENY)?) > 600
        || digest(v) != q.state
    {
        return Err(DENY);
    }
    let r: V = a
        .http
        .post(&a.exchange)
        .header("Accept", "application/json")
        .form(&[
            ("client_id", &a.client),
            ("client_secret", &a.secret),
            ("code", &q.code),
            ("redirect_uri", &a.callback()),
            ("code_verifier", &format!("pkce{v}")),
        ])
        .send()
        .await
        .map_err(|_| UP)?
        .json()
        .await
        .map_err(|_| UP)?;
    let token = r["access_token"].as_str().ok_or(DENY)?.to_string();
    let user = github(&a, &token, "user").await?;
    let id = random();
    let ttl = r["expires_in"].as_u64().unwrap_or(28800).min(28800);
    let session = Session {
        token,
        id: user["id"].as_u64().ok_or(UP)?,
        login: user["login"].as_str().ok_or(UP)?.into(),
    };
    let mut map = a.sessions.lock().unwrap();
    map.retain(|_, (until, _)| *until > Instant::now());
    if let Some(old) = cookie(&h, "__Host-acs") {
        map.remove(old);
    }
    map.insert(
        id.clone(),
        (Instant::now() + Duration::from_secs(ttl), session),
    );
    let mut response = Redirect::to("/workspace").into_response();
    for c in [bake("__Host-acs", &id, ttl), bake("__Host-flow", "", 0)] {
        response
            .headers_mut()
            .append("set-cookie", c.parse().unwrap());
    }
    Ok(response)
}
async fn logout(State(a): State<Shared>, h: HeaderMap) -> Result<Response> {
    a.check(&h)?;
    if let Some(id) = cookie(&h, "__Host-acs") {
        a.sessions.lock().unwrap().remove(id);
    }
    Ok(([("set-cookie", bake("__Host-acs", "", 0))], Json(json!({}))).into_response())
}
async fn github(a: &App, t: &str, path: &str) -> Result<V> {
    let r = a
        .http
        .get(format!("{}/{path}", a.github))
        .bearer_auth(t)
        .send()
        .await
        .map_err(|_| UP)?;
    match r.status().as_u16() {
        200 => r.json().await.map_err(|_| UP),
        204 => Ok(V::Null),
        401 => Err(Code::UNAUTHORIZED),
        403 | 404 => Err(DENY),
        _ => Err(UP),
    }
}
async fn membership(a: &App, s: &Session, id: u64) -> Result<String> {
    let p = a.projects.get(&id).ok_or(DENY)?;
    let r = github(a, &s.token, &format!("repositories/{id}")).await?;
    if r["id"] != id || r["owner"]["id"] != p.account {
        return Err(DENY);
    }
    let name = r["full_name"].as_str().ok_or(UP)?;
    github(
        a,
        &s.token,
        &format!("repos/{name}/collaborators/{}", s.login),
    )
    .await?;
    Ok(name.to_owned())
}
async fn me(State(a): State<Shared>, h: HeaderMap) -> Data {
    let Ok(s) = a.session(&h) else {
        return Ok(Json(json!({"ready":a.ready()})));
    };
    let mut projects = vec![];
    for (&id, p) in &a.projects {
        let name = match membership(&a, &s, id).await {
            Ok(n) => n,
            Err(DENY) => continue,
            Err(Code::UNAUTHORIZED) => {
                if let Some(id) = cookie(&h, "__Host-acs") {
                    a.sessions.lock().unwrap().remove(id);
                }
                return Ok(Json(json!({"ready":a.ready()})));
            }
            Err(e) => return Err(e),
        };
        let (ledger, publisher) = a.roles(id, s.id)?;
        projects.push(json!({"id":id,"name":name,"owner":p.owner==s.id,"ledger":ledger,"publisher":publisher,"hasOcto":p.octo.is_some(),"hasPanel":p.panel.is_some()}))
    }
    projects.sort_by_key(|v| v["id"].as_u64());
    Ok(Json(json!({"login":s.login,"id":s.id,"projects":projects})))
}
async fn list(a: &App, s: &Session, name: &str, what: &str) -> Result<Vec<V>> {
    let mut rows = vec![];
    for page in 1.. {
        let r = github(
            a,
            &s.token,
            &format!("repos/{name}/{what}?per_page=100&page={page}"),
        )
        .await?;
        let batch = r.as_array().ok_or(UP)?;
        rows.extend(batch.iter().cloned());
        if batch.len() < 100 {
            break;
        }
    }
    Ok(rows)
}
async fn pulls(State(a): State<Shared>, h: HeaderMap, Path(id): Path<u64>) -> Data {
    let s = a.session(&h)?;
    let name = membership(&a, &s, id).await?;
    Ok(Json(V::Array(list(&a,&s,&name,"pulls").await?.iter().map(|r|json!({"title":r["title"],"number":r["number"],"author":r["user"]["login"],"draft":r["draft"]})).collect())))
}
async fn members(State(a): State<Shared>, h: HeaderMap, Path(id): Path<u64>) -> Data {
    let s = a.session(&h)?;
    let name = membership(&a, &s, id).await?;
    let p = &a.projects[&id];
    if s.id != p.owner {
        return Err(DENY);
    }
    let mut rows = vec![];
    for r in list(&a, &s, &name, "collaborators").await? {
        let user = r["id"].as_u64().ok_or(UP)?;
        let (ledger, publisher) = a.roles(id, user)?;
        rows.push(json!({"id":user,"login":r["login"],"owner":user==p.owner,"ledger":ledger,"publisher":publisher}));
    }
    Ok(Json(V::Array(rows)))
}
#[derive(Deserialize)]
struct Grant {
    role: String,
    enabled: bool,
}
async fn grant(
    State(a): State<Shared>,
    h: HeaderMap,
    Path((id, user)): Path<(u64, u64)>,
    Json(g): Json<Grant>,
) -> Data {
    a.check(&h)?;
    let s = a.session(&h)?;
    let name = membership(&a, &s, id).await?;
    let p = &a.projects[&id];
    if s.id != p.owner || user == s.id {
        return Err(DENY);
    }
    if g.enabled
        && !list(&a, &s, &name, "collaborators")
            .await?
            .iter()
            .any(|v| v["id"] == user)
    {
        return Err(DENY);
    }
    save(&a, id, user, g)?;
    Ok(Json(json!({})))
}
fn save(a: &App, id: u64, user: u64, g: Grant) -> Result<()> {
    let p = a.projects.get(&id).ok_or(DENY)?;
    let col = match g.role.as_str() {
        "ledger" => "ledger",
        "publisher" => "publisher",
        _ => return Err(Code::BAD_REQUEST),
    };
    a.db.lock().unwrap().execute(&format!("INSERT INTO grants(repo,account,owner,user,{col}) VALUES(?,?,?,?,?) ON CONFLICT(repo,account,owner,user) DO UPDATE SET {col}=excluded.{col}"),params![id,p.account,p.owner,user,g.enabled]).map_err(|_|Code::INTERNAL_SERVER_ERROR)?;
    Ok(())
}
async fn read(r: reqwest::RequestBuilder) -> Result<V> {
    r.send()
        .await
        .map_err(|_| UP)?
        .error_for_status()
        .map_err(|_| UP)?
        .json()
        .await
        .map_err(|_| UP)
}
async fn ledger(State(a): State<Shared>, h: HeaderMap, Path(id): Path<u64>) -> Data {
    let s = a.session(&h)?;
    membership(&a, &s, id).await?;
    let c = a.projects[&id].octo.as_ref().ok_or(DENY)?;
    if !a.roles(id, s.id)?.0 {
        return Err(DENY);
    }
    let v = read(
        a.http
            .get(format!("{}/api/epistemic/claims-as-of", c.url))
            .bearer_auth(&c.key)
            .query(&[
                ("workspaceId", &c.project),
                ("asOfRecorded", &chrono::Utc::now().to_rfc3339()),
            ]),
    )
    .await?;
    let claims = v["claims"].as_array().ok_or(UP)?;
    Ok(Json(V::Array(
        claims
            .iter()
            .take(50)
            .map(|x| json!({"id":x["claimId"],"statement":x["statement"],"date":x["recordedAt"]}))
            .collect(),
    )))
}
async fn drafts_for(a: &App, c: &Service) -> Result<Vec<V>> {
    let state = read(
        a.http
            .get(format!("{}/api/state", c.url))
            .bearer_auth(&c.key),
    )
    .await?;
    Ok(state["posts"]
        .as_array()
        .ok_or(UP)?
        .iter()
        .filter(|x| x["project_id"] == c.project && x["status"] == "draft")
        .map(
            |x| json!({"id":x["id"],"title":x["title"],"body":x["body"],"version":x["updated_at"]}),
        )
        .collect())
}
async fn drafts(State(a): State<Shared>, h: HeaderMap, Path(id): Path<u64>) -> Data {
    let s = a.session(&h)?;
    membership(&a, &s, id).await?;
    let c = a.projects[&id].panel.as_ref().ok_or(DENY)?;
    if !a.roles(id, s.id)?.1 {
        return Err(DENY);
    }
    Ok(Json(V::Array(drafts_for(&a, c).await?)))
}
#[derive(Deserialize)]
struct Publish {
    version: String,
}
async fn publish(
    State(a): State<Shared>,
    h: HeaderMap,
    Path((id, post)): Path<(u64, String)>,
    Json(request): Json<Publish>,
) -> Data {
    a.check(&h)?;
    let s = a.session(&h)?;
    membership(&a, &s, id).await?;
    let c = a.projects[&id].panel.as_ref().ok_or(DENY)?;
    if !a.roles(id, s.id)?.1
        || post.len() != 36
        || !post.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-')
    {
        return Err(DENY);
    }
    if !drafts_for(&a, c)
        .await?
        .iter()
        .any(|d| d["id"] == post && d["version"] == request.version)
    {
        return Err(Code::CONFLICT);
    }
    if !a.roles(id, s.id)?.1 {
        return Err(DENY);
    }
    let response = read(
        a.http
            .put(format!("{}/api/posts/{post}", c.url))
            .bearer_auth(&c.key)
            .json(&json!({"status":"published"})),
    )
    .await?;
    if response["id"] != post || response["status"] != "published" {
        return Err(UP);
    }
    Ok(Json(json!({"published":true})))
}
fn app(db: Connection, projects: HashMap<u64, Project>) -> App {
    db.execute_batch("CREATE TABLE IF NOT EXISTS grants(repo INTEGER,account INTEGER,owner INTEGER,user INTEGER,ledger INTEGER NOT NULL DEFAULT 0,publisher INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(repo,account,owner,user))").unwrap();
    App {
        origin: env::var("ACS_ORIGIN").unwrap_or_else(|_| "https://acs.design-bakery.com".into()),
        client: var("ACS_CLIENT_ID"),
        secret: var("ACS_CLIENT_SECRET"),
        projects,
        db: Mutex::new(db),
        sessions: Mutex::default(),
        github: "https://api.github.com".into(),
        exchange: "https://github.com/login/oauth/access_token".into(),
        http: Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .user_agent("ACS-workspace")
            .timeout(Duration::from_secs(15))
            .build()
            .unwrap(),
    }
}
fn router(a: Shared) -> Router {
    Router::new()
        .route("/api/workspace/me", get(me))
        .route("/api/workspace/login", get(login))
        .route("/api/workspace/callback", get(callback))
        .route("/api/workspace/logout", post(logout))
        .route("/api/workspace/{id}/pulls", get(pulls))
        .route("/api/workspace/{id}/members", get(members))
        .route("/api/workspace/{id}/members/{user}", put(grant))
        .route("/api/workspace/{id}/ledger", get(ledger))
        .route("/api/workspace/{id}/drafts", get(drafts))
        .route("/api/workspace/{id}/drafts/{post}", post(publish))
        .layer(axum::middleware::map_response(
            |mut response: Response| async move {
                response
                    .headers_mut()
                    .insert("cache-control", "no-store".parse().unwrap());
                response
                    .headers_mut()
                    .insert("referrer-policy", "no-referrer".parse().unwrap());
                response
            },
        ))
        .with_state(a)
}
#[tokio::main]
async fn main() {
    let projects = match env::var("ACS_PROJECTS") {
        Ok(data) if !data.is_empty() => serde_json::from_str(&data)
            .unwrap_or_else(|_| panic!("Invalid ACS_PROJECTS configuration")),
        _ => HashMap::new(),
    };
    let db =
        Connection::open(env::var("ACS_DB").unwrap_or_else(|_| "workspace.sqlite".into())).unwrap();
    let addr = env::var("ACS_BIND").unwrap_or_else(|_| "127.0.0.1:4190".into());
    axum::serve(
        tokio::net::TcpListener::bind(addr).await.unwrap(),
        router(Arc::new(app(db, projects))),
    )
    .await
    .unwrap()
}

#[cfg(test)]
mod tests;
