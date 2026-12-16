use super::*;
use axum::extract::Form;
use std::sync::atomic::{AtomicBool, Ordering};

async fn serve(router: Router) -> String {
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = l.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(l, router).await.unwrap() });
    format!("http://{addr}")
}
fn setup() -> App {
    let mut a = app(
        Connection::open_in_memory().unwrap(),
        serde_json::from_value(json!({"11":{"owner":1,"account":1},"22":{"owner":1,"account":1}}))
            .unwrap(),
    );
    a.client = "fixture".into();
    a.secret = "server-only".into();
    a.origin = "https://demo.test".into();
    a
}
#[test]
fn independent_grants() {
    let a = setup();
    for role in ["publisher", "ledger"] {
        save(
            &a,
            11,
            2,
            Grant {
                role: role.into(),
                enabled: true,
            },
        )
        .unwrap()
    }
    assert_eq!(a.roles(11, 2), Ok((true, true)));
    assert_eq!(a.roles(22, 2), Ok((false, false)));
    assert_eq!(a.roles(11, 3), Ok((false, false)));
    assert_eq!(a.roles(33, 2), Err(DENY));
    save(
        &a,
        11,
        2,
        Grant {
            role: "ledger".into(),
            enabled: false,
        },
    )
    .unwrap();
    assert_eq!(a.roles(11, 2), Ok((false, true)));
    assert!(
        save(
            &a,
            11,
            2,
            Grant {
                role: "owner".into(),
                enabled: true
            }
        )
        .is_err()
    );
}
#[tokio::test]
async fn login_to_logout() {
    let allowed = Arc::new(AtomicBool::new(true));
    let check = allowed.clone();
    let api=Router::new()
 .route("/token",post(|Form(fields):Form<HashMap<String,String>>|async move{
 assert_eq!(fields["client_secret"],"server-only");
 assert_eq!(digest(&fields["code_verifier"]),fields["code"]);
 Json(json!({"access_token":"fixture-credential"}))}))
 .route("/user",get(||async{Json(json!({"id":2,"login":"ari"}))}))
 .route("/repositories/11",get(||async{Json(json!({"id":11,"owner":{"id":1},"full_name":"org/web"}))}))
 .route("/repos/org/web/collaborators/ari",get(move||async move{if check.load(Ordering::SeqCst){Code::NO_CONTENT}else{Code::NOT_FOUND}}))
 .route("/repos/org/web/pulls",get(||async{Json(json!([{"number":15,"title":"Example","user":{"login":"jo"},"draft":false,"extra":"filtered"}]))}))
 .route("/api/epistemic/claims-as-of",get(||async{Json(json!({"claims":[{"claimId":"a","statement":"hello","provenance":"private"}]}))}));
    let mut app = setup();
    app.github = serve(api).await;
    app.exchange = format!("{}/token", app.github);
    app.projects.get_mut(&11).unwrap().octo = Some(Service {
        url: app.github.clone(),
        key: "private".into(),
        project: "11".into(),
    });
    let a = Arc::new(app);
    let root = format!("{}/api/workspace", serve(router(a.clone())).await);
    let c = &a.http;
    let login = c.get(format!("{root}/login")).send().await.unwrap();
    let location = reqwest::Url::parse(login.headers()["location"].to_str().unwrap()).unwrap();
    let params: HashMap<_, _> = location.query_pairs().collect();
    let flow = login.headers()["set-cookie"]
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap();
    let callback = |state: &str| {
        c.get(format!("{root}/callback"))
            .header("Cookie", flow)
            .query(&[
                ("state", state),
                ("code", params["code_challenge"].as_ref()),
            ])
    };
    assert_eq!(callback("wrong").send().await.unwrap().status(), DENY);
    let signed = callback(&params["state"]).send().await.unwrap();
    assert_eq!(signed.status(), Code::SEE_OTHER);
    let raw = signed.headers()["set-cookie"].to_str().unwrap();
    assert!(raw.contains("HttpOnly; Secure") && !raw.contains("credential"));
    let session = raw.split(';').next().unwrap();
    let get = |path: &str| c.get(format!("{root}/{path}")).header("cookie", session);
    let me: V = get("me").send().await.unwrap().json().await.unwrap();
    assert_eq!(me["projects"].as_array().unwrap().len(), 1);
    assert_eq!(me["login"], "ari");
    assert_eq!(get("11/members").send().await.unwrap().status(), DENY);
    assert_eq!(get("11/ledger").send().await.unwrap().status(), DENY);
    save(
        &a,
        11,
        2,
        Grant {
            role: "ledger".into(),
            enabled: true,
        },
    )
    .unwrap();
    let ledger = get("11/ledger").send().await.unwrap().text().await.unwrap();
    assert!(ledger.contains("hello") && !ledger.contains("private"));
    let pulls = get("11/pulls").send().await.unwrap().text().await.unwrap();
    assert!(pulls.contains("Example") && !pulls.contains("filtered"));
    allowed.store(false, Ordering::SeqCst);
    assert_eq!(get("11/ledger").send().await.unwrap().status(), DENY);
    let logout = |origin: &str| {
        c.post(format!("{root}/logout"))
            .header("origin", origin)
            .header("cookie", session)
    };
    assert_eq!(
        logout("https://other.test").send().await.unwrap().status(),
        DENY
    );
    assert_eq!(logout(&a.origin).send().await.unwrap().status(), Code::OK);
    assert_eq!(
        get("11/pulls").send().await.unwrap().status(),
        Code::UNAUTHORIZED
    );
}

#[tokio::test]
async fn publish_is_project_scoped_and_requires_current_version() {
    const ID: &str = "00000000-0000-0000-0000-000000000001";
    const OTHER: &str = "00000000-0000-0000-0000-000000000002";
    let api = Router::new()
        .route(
            "/repositories/11",
            get(|| async { Json(json!({"id":11,"owner":{"id":1},"full_name":"org/web"})) }),
        )
        .route(
            "/repos/org/web/collaborators/ari",
            get(|| async { Code::NO_CONTENT }),
        )
        .route(
            "/api/state",
            get(|| async {
                Json(json!({"posts":[
                {"id":ID,"status":"draft","project_id":"mine","updated_at":"v2"},
                {"id":OTHER,"status":"draft","project_id":"other","updated_at":"v2"}
                ]}))
            }),
        )
        .route(
            "/api/posts/{id}",
            put(|Path(id): Path<String>, Json(body): Json<V>| async move {
                assert_eq!(id, ID);
                assert_eq!(body, json!({"status":"published"}));
                Json(json!({"id":id,"status":"published"}))
            }),
        );
    let mut app = setup();
    app.github = serve(api).await;
    app.projects.get_mut(&11).unwrap().panel = Some(Service {
        url: app.github.clone(),
        key: "private".into(),
        project: "mine".into(),
    });
    app.sessions.lock().unwrap().insert(
        "test".into(),
        (
            Instant::now() + Duration::from_secs(60),
            Session {
                token: "test".into(),
                login: "ari".into(),
                id: 2,
            },
        ),
    );
    let a = Arc::new(app);
    let url = serve(router(a.clone())).await;
    let publish = |id: &str, version: &str| {
        a.http
            .post(format!("{url}/api/workspace/11/drafts/{id}"))
            .header("origin", &a.origin)
            .header("cookie", "__Host-acs=test")
            .json(&json!({"version":version}))
    };
    assert_eq!(publish(ID, "v2").send().await.unwrap().status(), DENY);
    save(
        &a,
        11,
        2,
        Grant {
            role: "publisher".into(),
            enabled: true,
        },
    )
    .unwrap();
    for (id, v) in [(OTHER, "v2"), (ID, "v1")] {
        assert_eq!(
            publish(id, v).send().await.unwrap().status(),
            Code::CONFLICT
        );
    }
    assert_eq!(publish(ID, "v2").send().await.unwrap().status(), Code::OK);
    save(
        &a,
        11,
        2,
        Grant {
            role: "publisher".into(),
            enabled: false,
        },
    )
    .unwrap();
    assert_eq!(publish(ID, "v2").send().await.unwrap().status(), DENY);
}
