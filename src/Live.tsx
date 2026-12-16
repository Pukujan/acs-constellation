import { useEffect, useRef, useState } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
} from "@tanstack/react-query";
import { assign, fromPromise, setup } from "xstate";
import { useMachine } from "@xstate/react";
import {
  AlertCircle,
  BookOpen,
  Building2,
  Cable,
  Check,
  Copy,
  Github,
  GitPullRequest,
  KeyRound,
  LockKeyhole,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./components/ui/tabs";
import { Button } from "./components/ui/button";
import { Alert, AlertDescription } from "./components/ui/alert";
import { Toggle } from "./Toggle";
import { Brand, Endpoint } from "./App";
import { words as w } from "../content/live";
import copy from "../content/acs.json";

type RoleName = "owner" | "admin" | "collaborator" | "reviewer";

type Permissions = {
  acs_studio_kit: boolean;
  dev_ledger_and_test_data: boolean;
  live_app_data: boolean;
  publisher: boolean;
  working_key_lease: boolean;
  prod_data: boolean;
  server_management: boolean;
};

type OrgSummary = {
  org_id: string;
  name: string;
  owner_handle: string;
  base_role: RoleName;
};

type ConnectedApp = {
  app_name: string;
  status: "connected" | "not_linked" | "revoked";
  updated_at: number;
};

type UserSession = {
  authenticated: boolean;
  oauth_configured: boolean;
  github_repo_access?: boolean;
  user?: { handle: string; email?: string | null };
  default_org_id?: string | null;
  orgs?: OrgSummary[];
  connected_apps?: ConnectedApp[];
};

type GithubRepoItem = {
  full_name: string;
  name: string;
  owner: string;
  description: string;
  private: boolean;
  default_branch: string;
  html_url: string;
};

type ProjectItem = {
  org_id: string;
  repo: string;
  description: string;
  dev_workspace_label: string;
  prod_workspace_label?: string | null;
  role: RoleName;
  permissions: Permissions;
  pending_reviews: number;
  current_decisions: number;
};

type ReviewCard = {
  review_id: string;
  title: string;
  author_handle: string;
  harness: string;
  summary: string;
  checks: { name: string; status: string }[];
  status: string;
  decided_by?: string | null;
  decision_note?: string | null;
};

type DecisionItem = {
  decision_id: string;
  title: string;
  rationale: string;
  source: string;
  status: "current" | "superseded";
  supersedes_id?: string | null;
  created_by: string;
};

type TeamMember = {
  handle: string;
  email?: string | null;
  base_role: RoleName;
  projects: Record<string, { role: RoleName; permissions: Permissions }>;
};

type PendingInvite = {
  invite_id: string;
  target_value: string;
  repos: string[];
  base_role: RoleName;
  dev_ledger_and_test_data: boolean;
  live_app_data: boolean;
  publisher: boolean;
  working_key_lease: boolean;
};

type TeamRoster = {
  org_id: string;
  members: TeamMember[];
  pending_invites: PendingInvite[];
};

type BindingItem = {
  binding_id: string;
  lane: "dev_test" | "prod";
  target_ref: string;
  secret_fingerprint: string;
  allowed_actions: string[];
};

type LeaseResponse = {
  lease_id: string;
  lease_token: string;
  lane: "dev_test" | "prod";
  scopes: string[];
};

const client = new QueryClient({
  defaultOptions: {
    queries: { retry: false, gcTime: 0, refetchOnWindowFocus: "always" },
  },
});

async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch("/api/workspace/" + path.replace(/^\/+/, ""), {
    signal,
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401) {
    window.dispatchEvent(new Event("acs-expired"));
  }
  if (!response.ok) {
    let msg = String(response.status);
    try {
      const err = (await response.json()) as { message?: string };
      if (err?.message) msg = err.message;
    } catch {
      // ignore non-json
    }
    throw new Error(msg);
  }
  return response.json() as Promise<T>;
}

const machine = setup({
  types: {} as {
    context: { session: UserSession | null };
    events:
      | { type: "RETRY" }
      | { type: "LOGIN" }
      | { type: "LOGOUT" }
      | { type: "RESET" };
  },
  actors: {
    session: fromPromise<UserSession>(({ signal }) =>
      api<UserSession>("auth/status", "GET", undefined, signal),
    ),
    logout: fromPromise(() => api("auth/logout", "POST")),
  },
}).createMachine({
  initial: "checking",
  context: { session: null },
  states: {
    checking: {
      entry: [() => client.clear(), assign({ session: null })],
      invoke: {
        src: "session",
        onDone: [
          {
            guard: ({ event }) => Boolean(event.output?.authenticated),
            target: "inside",
            actions: assign({ session: ({ event }) => event.output }),
          },
          {
            guard: ({ event }) => Boolean(event.output?.oauth_configured),
            target: "outside",
          },
          { target: "setup" },
        ],
        onError: "error",
      },
    },
    setup: { on: { RETRY: "checking" } },
    outside: { on: { LOGIN: "redirect" } },
    redirect: { entry: () => location.assign("/api/workspace/login") },
    inside: { on: { LOGOUT: "ending", RESET: "checking" } },
    ending: {
      entry: [() => client.clear(), assign({ session: null })],
      invoke: { src: "logout", onDone: "checking", onError: "checking" },
    },
    error: { on: { RETRY: "checking" } },
  },
});

const ROLE_LABEL: Record<RoleName, string> = {
  owner: w.roleOwner,
  admin: w.roleAdmin,
  collaborator: w.roleCollab,
  reviewer: w.roleReviewer,
};

const APP_LIST = ["Antigravity", "Claude Code", "Codex", "Cursor"] as const;
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const REPO_NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;

function ErrorBanner({
  message,
  onDismiss,
  onRetry,
}: {
  message: string;
  onDismiss?: () => void;
  onRetry?: () => void;
}) {
  if (!message) return null;
  return (
    <div className="acs-error-banner" role="alert">
      <AlertCircle aria-hidden="true" />
      <span>{message}</span>
      {(onRetry || onDismiss) && (
        <div className="acs-error-actions">
          {onRetry && (
            <button type="button" className="acs-mini-btn" onClick={onRetry}>
              {w.tryAgain}
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              className="acs-error-close"
              aria-label={w.dismissError}
              onClick={onDismiss}
            >
              <X />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function slugifyOrgId(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63);
}

export default function Live() {
  const [state, send] = useMachine(machine);
  useEffect(() => {
    const reset = () => send({ type: "RESET" });
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload();
    };
    window.addEventListener("acs-expired", reset);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("acs-expired", reset);
      window.removeEventListener("pageshow", restore);
    };
  }, [send]);

  if (state.matches("inside") && state.context.session?.user) {
    return (
      <QueryClientProvider client={client}>
        <Desk
          initialSession={state.context.session}
          exit={() => send({ type: "LOGOUT" })}
        />
      </QueryClientProvider>
    );
  }

  const login = state.matches("outside");
  const retry = state.matches("setup") || state.matches("error");
  return (
    <main className="entry">
      <header>
        <Brand />
      </header>
      <article className="panel">
        <img src="/spark.svg" alt="" />
        <h1>{w.signInTitle}</h1>
        <p role="status">
          {login
            ? w.intro
            : state.matches("setup")
              ? w.setup
              : state.matches("error")
                ? w.failed
                : state.matches("ending")
                  ? w.logout
                  : w.checking}
        </p>
        {login && (
          <sakuga-button onClick={() => send({ type: "LOGIN" })}>
            <Github /> {copy.login}
          </sakuga-button>
        )}
        {retry && (
          <Button onClick={() => send({ type: "RETRY" })}>{w.tryAgain}</Button>
        )}
        <a href="/workspace/preview">{w.exploreDemo}</a>
        <a href="/">{copy.back}</a>
      </article>
    </main>
  );
}

const sections = [
  ["reviews", "Review", GitPullRequest],
  ["decisions", "Decisions", BookOpen],
  ["team", "Teammates", Users],
  ["keys", "Keys", KeyRound],
  ["tools", "Tools", Cable],
] as const;

function Desk({
  initialSession,
  exit,
}: {
  initialSession: UserSession;
  exit: () => void;
}) {
  const meQuery = useQuery({
    queryKey: ["me"],
    queryFn: ({ signal }) =>
      api<{
        user: { handle: string; email?: string | null };
        default_org_id?: string | null;
        github_repo_access?: boolean;
        orgs: OrgSummary[];
        connected_apps: ConnectedApp[];
      }>("me", "GET", undefined, signal),
    initialData: {
      user: initialSession.user!,
      default_org_id: initialSession.default_org_id,
      github_repo_access: initialSession.github_repo_access,
      orgs: initialSession.orgs ?? [],
      connected_apps: initialSession.connected_apps ?? [],
    },
  });

  const orgs = meQuery.data.orgs;
  const [orgId, setOrgId] = useState(
    () => initialSession.default_org_id || orgs[0]?.org_id || "",
  );
  const activeOrg = orgs.find((o) => o.org_id === orgId) ?? orgs[0];
  const effectiveOrgId = activeOrg?.org_id ?? "";

  const projectsQuery = useQuery({
    queryKey: ["projects", effectiveOrgId],
    enabled: Boolean(effectiveOrgId),
    queryFn: ({ signal }) =>
      api<{ projects: ProjectItem[] }>(
        `orgs/${effectiveOrgId}/projects`,
        "GET",
        undefined,
        signal,
      ),
  });

  const projects = projectsQuery.data?.projects ?? [];
  const [selectedRepo, setSelectedRepo] = useState("");
  const project =
    projects.find((p) => p.repo === selectedRepo) ?? projects[0] ?? null;

  const [orgDialogOpen, setOrgDialogOpen] = useState(false);
  const [editOrgDialogOpen, setEditOrgDialogOpen] = useState(false);
  const [projDialogOpen, setProjDialogOpen] = useState(false);
  const orgDialogRef = useRef<HTMLDialogElement>(null);
  const editOrgDialogRef = useRef<HTMLDialogElement>(null);
  const projDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dlg = orgDialogRef.current;
    if (!dlg) return;
    if (orgDialogOpen && !dlg.open) dlg.showModal();
    if (!orgDialogOpen && dlg.open) dlg.close();
  }, [orgDialogOpen]);

  useEffect(() => {
    const dlg = editOrgDialogRef.current;
    if (!dlg) return;
    if (editOrgDialogOpen && !dlg.open) dlg.showModal();
    if (!editOrgDialogOpen && dlg.open) dlg.close();
  }, [editOrgDialogOpen]);

  useEffect(() => {
    const dlg = projDialogRef.current;
    if (!dlg) return;
    if (projDialogOpen && !dlg.open) dlg.showModal();
    if (!projDialogOpen && dlg.open) dlg.close();
  }, [projDialogOpen]);

  const canAddProject =
    activeOrg?.base_role === "owner" || activeOrg?.base_role === "admin";
  const canEditOrg = activeOrg?.base_role === "owner";

  return (
    <main className="desk live">
      <header>
        <Brand />
        <div className="group">
          <strong>@{meQuery.data.user.handle}</strong>
          <Button onClick={exit}>
            <LogOut />
            Sign out
          </Button>
        </div>
      </header>

      {!orgs.length ? (
        <article className="panel acs-onboard-panel">
          <CreateOrgForm
            onDone={(createdOrgId, createdRepo) => {
              setOrgId(createdOrgId);
              if (createdRepo) setSelectedRepo(createdRepo);
              void client.invalidateQueries({ queryKey: ["me"] });
              void client.invalidateQueries({ queryKey: ["projects", createdOrgId] });
            }}
          />
        </article>
      ) : projectsQuery.isSuccess && !project ? (
        <article className="panel acs-onboard-panel">
          <div className="acs-side-head">
            <label htmlFor="onboard-org">
              <Building2 />
              {w.orgLabel}
            </label>
            <div className="acs-side-actions">
              {canEditOrg && (
                <button
                  type="button"
                  className="acs-mini-btn"
                  onClick={() => setEditOrgDialogOpen(true)}
                >
                  <Pencil /> {w.editShort}
                </button>
              )}
              <button
                type="button"
                className="acs-mini-btn"
                onClick={() => setOrgDialogOpen(true)}
              >
                <Plus /> {w.newShort}
              </button>
            </div>
          </div>
          <select
            id="onboard-org"
            className="acs-onboard-select"
            value={effectiveOrgId}
            onChange={(e) => {
              setOrgId(e.target.value);
              setSelectedRepo("");
            }}
          >
            {orgs.map((o) => (
              <option key={o.org_id} value={o.org_id}>
                {o.name}
              </option>
            ))}
          </select>
          {canAddProject ? (
            <AddProjectForm
              orgId={effectiveOrgId}
              existingRepos={projects.map((p) => p.repo)}
              githubRepoAccess={Boolean(meQuery.data.github_repo_access)}
              onDone={(createdRepo) => {
                setSelectedRepo(createdRepo);
                void client.invalidateQueries({ queryKey: ["projects", effectiveOrgId] });
              }}
            />
          ) : (
            <p>{w.empty}</p>
          )}
        </article>
      ) : projectsQuery.isPending || !project ? (
        <article className="panel">
          <p role="status">{w.checking}</p>
        </article>
      ) : (
        <Tabs key={`${effectiveOrgId}:${project.repo}`} defaultValue="reviews" className="layout">
          <aside>
            <div className="acs-side-head">
              <label htmlFor="org">
                <Building2 />
                {w.orgLabel}
              </label>
              <div className="acs-side-actions">
                {canEditOrg && (
                  <button
                    type="button"
                    className="acs-mini-btn"
                    onClick={() => setEditOrgDialogOpen(true)}
                  >
                    <Pencil /> {w.editShort}
                  </button>
                )}
                <button
                  type="button"
                  className="acs-mini-btn"
                  onClick={() => setOrgDialogOpen(true)}
                >
                  <Plus /> {w.newShort}
                </button>
              </div>
            </div>
            <select
              id="org"
              value={effectiveOrgId}
              onChange={(e) => {
                setOrgId(e.target.value);
                setSelectedRepo("");
              }}
            >
              {orgs.map((o) => (
                <option key={o.org_id} value={o.org_id}>
                  {o.name}
                </option>
              ))}
            </select>

            <div className="acs-side-head">
              <label htmlFor="repo">
                <Github />
                {w.repoLabel}
              </label>
              {canAddProject && (
                <button
                  type="button"
                  className="acs-mini-btn"
                  onClick={() => setProjDialogOpen(true)}
                >
                  <Plus /> {w.newShort}
                </button>
              )}
            </div>
            <select
              id="repo"
              value={project.repo}
              onChange={(e) => setSelectedRepo(e.target.value)}
            >
              {projects.map((x) => (
                <option key={x.repo} value={x.repo}>
                  {x.repo}
                </option>
              ))}
            </select>

            <TabsList asChild>
              <nav>
                {sections.map(([key, name, Icon]) => (
                  <TabsTrigger key={key} value={key}>
                    <Icon />
                    {name}
                  </TabsTrigger>
                ))}
              </nav>
            </TabsList>

            <section>
              <strong>{ROLE_LABEL[project.role]}</strong>
              <p>
                ACS + Studio Kit
                {project.permissions.dev_ledger_and_test_data && ` · ${w.colDev}`}
                {project.permissions.live_app_data && ` · ${w.colLive}`}
                {project.permissions.publisher && ` · ${w.colPub}`}
              </p>
            </section>
          </aside>

          <article>
            <small>
              {activeOrg?.name} / {project.repo}
            </small>
            <TabsContent value="reviews">
              <h1>Review</h1>
              <ReviewsPanel orgId={effectiveOrgId} project={project} />
            </TabsContent>
            <TabsContent value="decisions">
              <h1>Decisions</h1>
              <DecisionsPanel orgId={effectiveOrgId} project={project} />
            </TabsContent>
            <TabsContent value="team">
              <h1>Teammates</h1>
              <TeamPanel
                orgId={effectiveOrgId}
                project={project}
                viewerRole={activeOrg?.base_role ?? project.role}
              />
            </TabsContent>
            <TabsContent value="keys">
              <h1>Keys</h1>
              <KeysPanel orgId={effectiveOrgId} project={project} />
            </TabsContent>
            <TabsContent value="tools">
              <h1>Tools</h1>
              <ToolsPanel apps={meQuery.data.connected_apps} />
            </TabsContent>
          </article>
        </Tabs>
      )}

      <dialog
        ref={orgDialogRef}
        className="acs-dialog"
        onClose={() => setOrgDialogOpen(false)}
      >
        <button
          type="button"
          className="close"
          aria-label={w.cancelBtn}
          onClick={() => setOrgDialogOpen(false)}
        >
          <X />
        </button>
        {orgDialogOpen && (
          <CreateOrgForm
            onDone={(createdOrgId, createdRepo) => {
              setOrgDialogOpen(false);
              setOrgId(createdOrgId);
              if (createdRepo) setSelectedRepo(createdRepo);
              void client.invalidateQueries({ queryKey: ["me"] });
              void client.invalidateQueries({ queryKey: ["projects", createdOrgId] });
            }}
            onCancel={() => setOrgDialogOpen(false)}
          />
        )}
      </dialog>

      <dialog
        ref={editOrgDialogRef}
        className="acs-dialog"
        onClose={() => setEditOrgDialogOpen(false)}
      >
        <button
          type="button"
          className="close"
          aria-label={w.cancelBtn}
          onClick={() => setEditOrgDialogOpen(false)}
        >
          <X />
        </button>
        {editOrgDialogOpen && activeOrg && (
          <EditOrgForm
            org={activeOrg}
            onRenamed={() => {
              setEditOrgDialogOpen(false);
              void client.invalidateQueries({ queryKey: ["me"] });
            }}
            onDeleted={() => {
              setEditOrgDialogOpen(false);
              setOrgId("");
              setSelectedRepo("");
              void client.invalidateQueries({ queryKey: ["me"] });
            }}
            onCancel={() => setEditOrgDialogOpen(false)}
          />
        )}
      </dialog>

      <dialog
        ref={projDialogRef}
        className="acs-dialog"
        onClose={() => setProjDialogOpen(false)}
      >
        <button
          type="button"
          className="close"
          aria-label={w.cancelBtn}
          onClick={() => setProjDialogOpen(false)}
        >
          <X />
        </button>
        {projDialogOpen && effectiveOrgId && (
          <AddProjectForm
            orgId={effectiveOrgId}
            existingRepos={projects.map((p) => p.repo)}
            githubRepoAccess={Boolean(meQuery.data.github_repo_access)}
            onDone={(createdRepo) => {
              setProjDialogOpen(false);
              setSelectedRepo(createdRepo);
              void client.invalidateQueries({ queryKey: ["projects", effectiveOrgId] });
            }}
            onCancel={() => setProjDialogOpen(false)}
          />
        )}
      </dialog>
    </main>
  );
}

function CreateOrgForm({
  onDone,
  onCancel,
}: {
  onDone: (orgId: string, repo?: string) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState("");
  const [orgId, setOrgId] = useState("");
  const [idEdited, setIdEdited] = useState(false);
  const [firstRepo, setFirstRepo] = useState("");
  const [formErr, setFormErr] = useState("");

  const create = useMutation({
    mutationFn: async () => {
      const cleanName = name.trim();
      const cleanId = (orgId || slugifyOrgId(cleanName)).trim().toLowerCase();
      const cleanRepo = firstRepo.trim().toLowerCase();
      const createdOrg = await api<{ org_id: string }>("orgs", "POST", {
        org_id: cleanId,
        name: cleanName,
      });
      if (cleanRepo) {
        try {
          await api(`orgs/${createdOrg.org_id}/projects`, "POST", {
            repo: cleanRepo,
          });
        } catch (err) {
          onDone(createdOrg.org_id);
          throw err;
        }
      }
      return { orgId: createdOrg.org_id, repo: cleanRepo || undefined };
    },
    onSuccess: ({ orgId: id, repo }) => {
      setFormErr("");
      onDone(id, repo);
    },
    onError: (err: Error) => setFormErr(err.message || w.unsaved),
  });

  function submit() {
    if (create.isPending) return;
    const cleanName = name.trim();
    if (!cleanName) {
      setFormErr(w.orgNameEmptyError);
      return;
    }
    const cleanId = (orgId || slugifyOrgId(cleanName)).trim().toLowerCase();
    if (!cleanId) {
      setFormErr(w.orgIdEmptyError);
      return;
    }
    const cleanRepo = firstRepo.trim().toLowerCase();
    if (cleanRepo && !REPO_RE.test(cleanRepo)) {
      setFormErr(w.repoFormatError);
      return;
    }
    setFormErr("");
    create.mutate();
  }

  return (
    <div className="acs-onboard-box">
      <h2>{w.createOrgTitle}</h2>
      <p>{w.createOrgIntro}</p>
      <ErrorBanner message={formErr} onDismiss={() => setFormErr("")} />
      <form
        className="acs-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label htmlFor="new-org-name">{w.orgNameLabel}</label>
        <input
          id="new-org-name"
          placeholder={w.orgNamePlaceholder}
          value={name}
          onChange={(e) => {
            const val = e.target.value;
            setName(val);
            if (!idEdited) setOrgId(slugifyOrgId(val));
          }}
        />
        <label htmlFor="new-org-id">{w.orgIdLabel}</label>
        <input
          id="new-org-id"
          placeholder={w.orgIdPlaceholder}
          value={orgId}
          onChange={(e) => {
            setIdEdited(true);
            setOrgId(e.target.value.toLowerCase());
          }}
        />
        <label htmlFor="first-repo">{w.firstRepoLabel}</label>
        <input
          id="first-repo"
          placeholder={w.firstRepoPlaceholder}
          value={firstRepo}
          onChange={(e) => setFirstRepo(e.target.value)}
        />
        <div className="row actions">
          <sakuga-button disabled={create.isPending} onClick={submit}>
            <Plus /> {create.isPending ? w.creatingBtn : w.createOrgBtn}
          </sakuga-button>
          {onCancel && (
            <Button type="button" variant="outline" onClick={onCancel}>
              {w.cancelBtn}
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}

function EditOrgForm({
  org,
  onRenamed,
  onDeleted,
  onCancel,
}: {
  org: OrgSummary;
  onRenamed: () => void;
  onDeleted: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(org.name);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [formErr, setFormErr] = useState("");

  const rename = useMutation({
    mutationFn: (cleanName: string) =>
      api(`orgs/${org.org_id}`, "PATCH", { name: cleanName }),
    onSuccess: () => {
      setFormErr("");
      onRenamed();
    },
    onError: (err: Error) => setFormErr(err.message || w.unsaved),
  });

  const remove = useMutation({
    mutationFn: () => api(`orgs/${org.org_id}`, "DELETE"),
    onSuccess: () => {
      setFormErr("");
      onDeleted();
    },
    onError: (err: Error) => setFormErr(err.message || w.unsaved),
  });

  function submitRename() {
    if (rename.isPending || remove.isPending) return;
    const clean = name.trim();
    if (!clean) {
      setFormErr(w.orgNameEmptyError);
      return;
    }
    setFormErr("");
    rename.mutate(clean);
  }

  return (
    <div className="acs-onboard-box">
      <h2>{w.editOrgTitle}</h2>
      <ErrorBanner message={formErr} onDismiss={() => setFormErr("")} />
      <form
        className="acs-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submitRename();
        }}
      >
        <label htmlFor="edit-org-name">{w.orgNameLabel}</label>
        <input
          id="edit-org-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="row actions">
          <sakuga-button
            disabled={rename.isPending || remove.isPending}
            onClick={submitRename}
          >
            {rename.isPending ? w.savingBtn : w.saveChangesBtn}
          </sakuga-button>
          <Button type="button" variant="outline" onClick={onCancel}>
            {w.cancelBtn}
          </Button>
        </div>
      </form>
      <div className="acs-danger-zone">
        {!confirmDelete ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 /> {w.deleteOrgBtn}
          </Button>
        ) : (
          <div className="acs-confirm-box">
            <p>{w.deleteOrgConfirm}</p>
            <div className="row actions">
              <Button
                type="button"
                variant="destructive"
                disabled={remove.isPending}
                onClick={() => remove.mutate()}
              >
                {remove.isPending ? w.deletingBtn : w.confirmDeleteBtn}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={remove.isPending}
                onClick={() => setConfirmDelete(false)}
              >
                {w.cancelBtn}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function AddProjectForm({
  orgId,
  existingRepos = [],
  githubRepoAccess = false,
  onDone,
  onCancel,
}: {
  orgId: string;
  existingRepos?: string[];
  githubRepoAccess?: boolean;
  onDone: (repo: string) => void;
  onCancel?: () => void;
}) {
  const [mode, setMode] = useState<"pick" | "create" | "manual">("pick");
  const [search, setSearch] = useState("");
  const [repo, setRepo] = useState("");
  const [newRepoName, setNewRepoName] = useState("");
  const [isPrivate, setIsPrivate] = useState(true);
  const [description, setDescription] = useState("");
  const [formErr, setFormErr] = useState("");

  const existingSet = new Set(existingRepos.map((r) => r.toLowerCase()));

  const reposQuery = useQuery({
    queryKey: ["github-repos"],
    enabled: mode === "pick" || mode === "create",
    queryFn: ({ signal }) =>
      api<{ repos: GithubRepoItem[]; needs_reconnect: boolean }>(
        "github/repos",
        "GET",
        undefined,
        signal,
      ),
  });

  const connectExisting = useMutation({
    mutationFn: (item: GithubRepoItem) =>
      api<{ repo: string }>(`orgs/${orgId}/projects`, "POST", {
        repo: item.full_name,
        description: item.description,
      }),
    onSuccess: (res) => {
      setFormErr("");
      onDone(res.repo);
    },
    onError: (err: Error) => setFormErr(err.message || w.unsaved),
  });

  const createGithubRepo = useMutation({
    mutationFn: () =>
      api<{ repo: GithubRepoItem; project?: { repo: string } }>(
        "github/repos",
        "POST",
        {
          name: newRepoName.trim(),
          description: description.trim(),
          private: isPrivate,
          org_id: orgId,
        },
      ),
    onSuccess: (res) => {
      setFormErr("");
      onDone(res.project?.repo || res.repo.full_name);
    },
    onError: (err: Error) => setFormErr(err.message || w.unsaved),
  });

  const add = useMutation({
    mutationFn: async () => {
      const cleanRepo = repo.trim().toLowerCase();
      return api<{ repo: string }>(`orgs/${orgId}/projects`, "POST", {
        repo: cleanRepo,
        description: description.trim(),
      });
    },
    onSuccess: (res) => {
      setFormErr("");
      onDone(res.repo);
    },
    onError: (err: Error) => setFormErr(err.message || w.unsaved),
  });

  const needle = search.trim().toLowerCase();
  const filteredRepos = (reposQuery.data?.repos ?? []).filter(
    (item) =>
      !needle ||
      item.full_name.toLowerCase().includes(needle) ||
      item.description.toLowerCase().includes(needle),
  );
  const needsReconnect =
    reposQuery.data?.needs_reconnect === true ||
    (!githubRepoAccess && reposQuery.data?.needs_reconnect !== false);

  function submitCreate() {
    if (createGithubRepo.isPending) return;
    const cleanName = newRepoName.trim();
    if (!cleanName) {
      setFormErr(w.repoNameEmptyError);
      return;
    }
    if (
      cleanName === "." ||
      cleanName === ".." ||
      !REPO_NAME_RE.test(cleanName)
    ) {
      setFormErr(w.repoNameFormatError);
      return;
    }
    setFormErr("");
    createGithubRepo.mutate();
  }

  function submitManual() {
    if (add.isPending) return;
    const cleanRepo = repo.trim().toLowerCase();
    if (!cleanRepo) {
      setFormErr(w.repoEmptyError);
      return;
    }
    if (!REPO_RE.test(cleanRepo)) {
      setFormErr(w.repoFormatError);
      return;
    }
    setFormErr("");
    add.mutate();
  }

  return (
    <div className="acs-onboard-box">
      <h2>{w.addProjectTitle}</h2>
      <p>{w.addProjectIntro}</p>

      <div className="acs-mode-tabs" role="tablist">
        {(
          [
            ["pick", w.modePickRepo],
            ["create", w.modeCreateRepo],
            ["manual", w.modeManualRepo],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={mode === key}
            className={mode === key ? "acs-tab-btn active" : "acs-tab-btn"}
            onClick={() => {
              setMode(key);
              setFormErr("");
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <ErrorBanner message={formErr} onDismiss={() => setFormErr("")} />

      {mode === "pick" && (
        <div className="acs-picker-box">
          {reposQuery.isPending ? (
            <p role="status">{w.loadingRepos}</p>
          ) : reposQuery.isError ? (
            <ErrorBanner
              message={(reposQuery.error as Error)?.message || w.reposLoadFailed}
              onRetry={() => void reposQuery.refetch()}
            />
          ) : needsReconnect ? (
            <div className="acs-reconnect-box">
              <p>{w.reconnectGithubMsg}</p>
              <div className="row actions">
                <sakuga-button
                  onClick={() => location.assign("/api/workspace/login")}
                >
                  <Github /> {w.reconnectGithubBtn}
                </sakuga-button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setMode("manual")}
                >
                  {w.modeManualRepo}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="acs-search-row">
                <div className="acs-search-input">
                  <Search aria-hidden="true" />
                  <input
                    aria-label={w.searchReposPlaceholder}
                    placeholder={w.searchReposPlaceholder}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void reposQuery.refetch()}
                  aria-label={w.refreshReposBtn}
                >
                  <RefreshCw />
                </Button>
              </div>
              {!filteredRepos.length ? (
                <p>
                  {reposQuery.data?.repos.length
                    ? w.noMatchingRepos
                    : w.noReposFound}
                </p>
              ) : (
                <div className="acs-repo-list">
                  {filteredRepos.map((item) => {
                    const already = existingSet.has(
                      item.full_name.toLowerCase(),
                    );
                    const busy =
                      connectExisting.isPending &&
                      connectExisting.variables?.full_name === item.full_name;
                    return (
                      <div className="acs-repo-row" key={item.full_name}>
                        <div className="acs-repo-meta">
                          <strong>
                            {item.full_name}
                            <span className="acs-vis-pill">
                              {item.private ? w.privateBadge : w.publicBadge}
                            </span>
                          </strong>
                          {item.description && <small>{item.description}</small>}
                        </div>
                        {already ? (
                          <span className="acs-pill ok">
                            <Check /> {w.connectedBadge}
                          </span>
                        ) : (
                          <Button
                            type="button"
                            disabled={connectExisting.isPending}
                            onClick={() => connectExisting.mutate(item)}
                          >
                            {busy ? w.connectingBtn : w.connectBtn}
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
          {onCancel && (
            <div className="row actions">
              <Button type="button" variant="outline" onClick={onCancel}>
                {w.cancelBtn}
              </Button>
            </div>
          )}
        </div>
      )}

      {mode === "create" &&
        (reposQuery.isPending ? (
          <p role="status">{w.loadingRepos}</p>
        ) : needsReconnect ? (
          <div className="acs-reconnect-box">
            <p>{w.reconnectGithubMsg}</p>
            <div className="row actions">
              <sakuga-button
                onClick={() => location.assign("/api/workspace/login")}
              >
                <Github /> {w.reconnectGithubBtn}
              </sakuga-button>
              {onCancel && (
                <Button type="button" variant="outline" onClick={onCancel}>
                  {w.cancelBtn}
                </Button>
              )}
            </div>
          </div>
        ) : (
          <form
            className="acs-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              submitCreate();
            }}
          >
            <label htmlFor="create-gh-repo">{w.newRepoNameLabel}</label>
            <input
              id="create-gh-repo"
              placeholder={w.newRepoNamePlaceholder}
              value={newRepoName}
              onChange={(e) => setNewRepoName(e.target.value)}
            />
            <label htmlFor="create-gh-desc">{w.projectDescLabel}</label>
            <input
              id="create-gh-desc"
              placeholder={w.projectDescPlaceholder}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <div className="row acs-invite-toggles">
              <Toggle
                checkbox
                name={w.newRepoPrivateLabel}
                value={isPrivate}
                change={setIsPrivate}
              />
            </div>
            <div className="row actions">
              <sakuga-button
                disabled={createGithubRepo.isPending}
                onClick={submitCreate}
              >
                <Plus />{" "}
                {createGithubRepo.isPending
                  ? w.creatingBtn
                  : w.createAndConnectBtn}
              </sakuga-button>
              {onCancel && (
                <Button type="button" variant="outline" onClick={onCancel}>
                  {w.cancelBtn}
                </Button>
              )}
            </div>
          </form>
        ))}

      {mode === "manual" && (
        <form
          className="acs-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submitManual();
          }}
        >
          <label htmlFor="new-proj-repo">{w.repoInputLabel}</label>
          <input
            id="new-proj-repo"
            placeholder={w.repoPlaceholder}
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
          />
          <label htmlFor="new-proj-desc">{w.projectDescLabel}</label>
          <input
            id="new-proj-desc"
            placeholder={w.projectDescPlaceholder}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <div className="row actions">
            <sakuga-button disabled={add.isPending} onClick={submitManual}>
              <Plus /> {add.isPending ? w.addingBtn : w.addProjectBtn}
            </sakuga-button>
            {onCancel && (
              <Button type="button" variant="outline" onClick={onCancel}>
                {w.cancelBtn}
              </Button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}

function ReviewsPanel({
  orgId,
  project,
}: {
  orgId: string;
  project: ProjectItem;
}) {
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [formErr, setFormErr] = useState("");
  const basePath = `orgs/${orgId}/projects/${project.repo}`;
  const queryKey = ["reviews", orgId, project.repo];
  const q = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      api<{ reviews: ReviewCard[] }>(`${basePath}/reviews`, "GET", undefined, signal),
  });

  const createReview = useMutation({
    mutationFn: () =>
      api(`${basePath}/reviews`, "POST", {
        title: title.trim(),
        summary: summary.trim(),
        harness: "Antigravity",
      }),
    onSuccess: () => {
      setFormErr("");
      setTitle("");
      setSummary("");
      void client.invalidateQueries({ queryKey });
      void client.invalidateQueries({ queryKey: ["projects", orgId] });
    },
    onError: (err: Error) => setFormErr(err.message || w.unsaved),
  });

  const decide = useMutation({
    mutationFn: ({
      reviewId,
      decision,
    }: {
      reviewId: string;
      decision: "approve_and_merge" | "approve_visual" | "request_changes";
    }) =>
      api(`${basePath}/reviews/${reviewId}/decision`, "POST", { decision }),
    onSuccess: () => setFormErr(""),
    onError: (err: Error) => setFormErr(err.message || w.unsaved),
    onSettled: () => {
      void client.invalidateQueries({ queryKey });
      void client.invalidateQueries({ queryKey: ["projects", orgId] });
    },
  });

  if (q.isPending) return <p role="status">Loading…</p>;
  if (q.isError)
    return (
      <ErrorBanner
        message={(q.error as Error)?.message || w.error}
        onRetry={() => void q.refetch()}
      />
    );

  const canMerge = project.role === "owner" || project.role === "admin";
  const isReviewer = project.role === "reviewer";

  function submitReview() {
    if (createReview.isPending) return;
    if (!title.trim()) {
      setFormErr(w.reviewTitleEmptyError);
      return;
    }
    setFormErr("");
    createReview.mutate();
  }

  return (
    <>
      <ErrorBanner message={formErr} onDismiss={() => setFormErr("")} />
      {!isReviewer && (
        <form
          className="acs-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submitReview();
          }}
        >
          <input
            aria-label={w.reviewTitleLabel}
            placeholder={w.reviewTitleLabel}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <input
            aria-label={w.reviewSummaryLabel}
            placeholder={w.reviewSummaryLabel}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
          <Button type="submit" disabled={createReview.isPending}>
            <Plus /> {createReview.isPending ? w.addingBtn : w.openReview}
          </Button>
        </form>
      )}
      {!q.data.reviews.length && <p>{w.noReviews}</p>}
      {q.data.reviews.map((rev) => (
        <div className="tool" key={rev.review_id}>
          <small>
            @{rev.author_handle} · {rev.harness} · {rev.status}
          </small>
          <h3>{rev.title}</h3>
          {rev.summary && <p>{rev.summary}</p>}
          <div className="row acs-pills">
            {rev.checks.map((c) => (
              <span className="acs-pill ok" key={c.name}>
                <Check /> {c.name}
              </span>
            ))}
          </div>
          {rev.status === "pending" && (
            <div className="row actions">
              {canMerge && (
                <sakuga-button
                  disabled={decide.isPending}
                  onClick={() =>
                    decide.mutate({
                      reviewId: rev.review_id,
                      decision: "approve_and_merge",
                    })
                  }
                >
                  {w.approveMerge}
                </sakuga-button>
              )}
              {isReviewer && (
                <sakuga-button
                  disabled={decide.isPending}
                  onClick={() =>
                    decide.mutate({
                      reviewId: rev.review_id,
                      decision: "approve_visual",
                    })
                  }
                >
                  {w.approveVisual}
                </sakuga-button>
              )}
              <Button
                variant="outline"
                disabled={decide.isPending}
                onClick={() =>
                  decide.mutate({
                    reviewId: rev.review_id,
                    decision: "request_changes",
                  })
                }
              >
                {w.requestChanges}
              </Button>
            </div>
          )}
        </div>
      ))}
    </>
  );
}

function DecisionsPanel({
  orgId,
  project,
}: {
  orgId: string;
  project: ProjectItem;
}) {
  const [title, setTitle] = useState("");
  const [rationale, setRationale] = useState("");
  const [supersedesId, setSupersedesId] = useState("");
  const [formErr, setFormErr] = useState("");
  const basePath = `orgs/${orgId}/projects/${project.repo}`;
  const queryKey = ["decisions", orgId, project.repo];
  const q = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      api<{ decisions: DecisionItem[] }>(
        `${basePath}/decisions`,
        "GET",
        undefined,
        signal,
      ),
  });

  const save = useMutation({
    mutationFn: () =>
      api(`${basePath}/decisions`, "POST", {
        title: title.trim(),
        rationale: rationale.trim(),
        supersedes_id: supersedesId || null,
      }),
    onSuccess: () => {
      setFormErr("");
      setTitle("");
      setRationale("");
      setSupersedesId("");
      void client.invalidateQueries({ queryKey });
    },
    onError: (err: Error) => setFormErr(err.message || w.unsaved),
  });

  if (q.isPending) return <p role="status">Loading…</p>;
  if (q.isError)
    return (
      <ErrorBanner
        message={(q.error as Error)?.message || w.error}
        onRetry={() => void q.refetch()}
      />
    );

  const currentItems = q.data.decisions.filter((d) => d.status === "current");

  function submitDecision() {
    if (save.isPending) return;
    if (!title.trim()) {
      setFormErr(w.decisionTitleEmptyError);
      return;
    }
    setFormErr("");
    save.mutate();
  }

  return (
    <>
      <ErrorBanner message={formErr} onDismiss={() => setFormErr("")} />
      {project.role !== "reviewer" && (
        <form
          className="acs-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submitDecision();
          }}
        >
          <input
            aria-label={w.decisionTitleLabel}
            placeholder={w.decisionTitleLabel}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <input
            aria-label={w.decisionNoteLabel}
            placeholder={w.decisionNoteLabel}
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
          />
          {currentItems.length > 0 && (
            <select
              aria-label={w.replacesLabel}
              value={supersedesId}
              onChange={(e) => setSupersedesId(e.target.value)}
            >
              <option value="">{w.noneOption}</option>
              {currentItems.map((d) => (
                <option key={d.decision_id} value={d.decision_id}>
                  {d.title}
                </option>
              ))}
            </select>
          )}
          <sakuga-button disabled={save.isPending} onClick={submitDecision}>
            {save.isPending ? w.savingBtn : w.saveDecision}
          </sakuga-button>
        </form>
      )}
      {!q.data.decisions.length && <p>{w.noDecisions}</p>}
      {q.data.decisions.map((dec) => (
        <div
          className={dec.status === "superseded" ? "tool muted" : "tool"}
          key={dec.decision_id}
        >
          <small>
            {dec.status === "current" ? w.currentBadge : w.supersededBadge} · @
            {dec.created_by}
          </small>
          <h3 className={dec.status === "superseded" ? "acs-strike" : undefined}>
            {dec.title}
          </h3>
          {dec.rationale && <p>{dec.rationale}</p>}
        </div>
      ))}
    </>
  );
}

function TeamPanel({
  orgId,
  project,
  viewerRole,
}: {
  orgId: string;
  project: ProjectItem;
  viewerRole: RoleName;
}) {
  const [target, setTarget] = useState("");
  const [inviteRole, setInviteRole] = useState<"collaborator" | "reviewer" | "admin">("collaborator");
  const [invDev, setInvDev] = useState(true);
  const [invLease, setInvLease] = useState(true);
  const [invLive, setInvLive] = useState(false);
  const [invPub, setInvPub] = useState(false);
  const [panelErr, setPanelErr] = useState("");

  const canManage = viewerRole === "owner" || viewerRole === "admin";
  const isOwner = viewerRole === "owner";
  const queryKey = ["team", orgId, project.repo];
  const q = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      api<TeamRoster>(
        `orgs/${orgId}/team?repo=${encodeURIComponent(project.repo)}`,
        "GET",
        undefined,
        signal,
      ),
  });

  const togglePerm = useMutation({
    mutationFn: ({
      handle,
      patch,
    }: {
      handle: string;
      patch: Record<string, boolean>;
    }) =>
      api(
        `orgs/${orgId}/projects/${project.repo}/permissions/${handle}`,
        "PATCH",
        patch,
      ),
    onSuccess: () => setPanelErr(""),
    onError: (err: Error) => setPanelErr(err.message || w.unsaved),
    onSettled: () => {
      void client.invalidateQueries({ queryKey });
      void client.invalidateQueries({ queryKey: ["projects", orgId] });
    },
  });

  const sendInvite = useMutation({
    mutationFn: () =>
      api(`orgs/${orgId}/invites`, "POST", {
        github_handle_or_email: target.trim(),
        repos: [project.repo],
        base_role: inviteRole,
        dev_ledger_and_test_data: invDev,
        working_key_lease: invLease,
        live_app_data: isOwner ? invLive : false,
        publisher: inviteRole === "reviewer" ? false : invPub,
      }),
    onSuccess: () => {
      setPanelErr("");
      setTarget("");
      void client.invalidateQueries({ queryKey });
    },
    onError: (err: Error) => setPanelErr(err.message || w.unsaved),
  });

  const revokeInvite = useMutation({
    mutationFn: (inviteId: string) =>
      api(`orgs/${orgId}/invites/${inviteId}`, "DELETE"),
    onSuccess: () => setPanelErr(""),
    onError: (err: Error) => setPanelErr(err.message || w.unsaved),
    onSettled: () => client.invalidateQueries({ queryKey }),
  });

  if (q.isPending) return <p role="status">Loading…</p>;
  if (q.isError)
    return (
      <ErrorBanner
        message={(q.error as Error)?.message || w.error}
        onRetry={() => void q.refetch()}
      />
    );

  function submitInvite() {
    if (sendInvite.isPending) return;
    if (!target.trim()) {
      setPanelErr(w.inviteEmptyError);
      return;
    }
    setPanelErr("");
    sendInvite.mutate();
  }

  return (
    <>
      <p>{w.managed}</p>
      <ErrorBanner message={panelErr} onDismiss={() => setPanelErr("")} />
      <div className="person acs-team-grid">
        <strong>GitHub</strong>
        <small>{w.colDev}</small>
        <small>{w.colLease}</small>
        <small>{w.colLive}</small>
        <small>{w.colPub}</small>
      </div>
      {q.data.members.map((m) => {
        const proj = m.projects[project.repo];
        if (!proj) return null;
        const memberIsOwner = proj.role === "owner";
        const memberIsReviewer = proj.role === "reviewer";
        const perms = proj.permissions;
        const rowLocked = !canManage || memberIsOwner || togglePerm.isPending;
        return (
          <div className="person acs-team-grid" key={m.handle}>
            <strong>
              @{m.handle}
              <small>{ROLE_LABEL[proj.role]}</small>
            </strong>
            <Toggle
              key={`dev-${m.handle}-${perms.dev_ledger_and_test_data}-${q.dataUpdatedAt}`}
              name={`${m.handle} ${w.colDev}`}
              value={perms.dev_ledger_and_test_data}
              disabled={rowLocked}
              change={(v) =>
                togglePerm.mutate({
                  handle: m.handle,
                  patch: { dev_ledger_and_test_data: v },
                })
              }
            />
            <Toggle
              key={`lease-${m.handle}-${perms.working_key_lease}-${q.dataUpdatedAt}`}
              name={`${m.handle} ${w.colLease}`}
              value={perms.working_key_lease}
              disabled={rowLocked}
              change={(v) =>
                togglePerm.mutate({
                  handle: m.handle,
                  patch: { working_key_lease: v },
                })
              }
            />
            <Toggle
              key={`live-${m.handle}-${perms.live_app_data}-${q.dataUpdatedAt}`}
              name={`${m.handle} ${w.colLive}`}
              value={perms.live_app_data}
              disabled={!isOwner || memberIsOwner || memberIsReviewer || togglePerm.isPending}
              change={(v) =>
                togglePerm.mutate({
                  handle: m.handle,
                  patch: { live_app_data: v },
                })
              }
            />
            <Toggle
              key={`pub-${m.handle}-${perms.publisher}-${q.dataUpdatedAt}`}
              name={`${m.handle} ${w.colPub}`}
              value={perms.publisher}
              disabled={rowLocked || memberIsReviewer}
              change={(v) =>
                togglePerm.mutate({
                  handle: m.handle,
                  patch: { publisher: v },
                })
              }
            />
          </div>
        );
      })}

      <p className="acs-owner-note">
        <LockKeyhole /> {w.ownerBoundary}
      </p>

      {canManage && (
        <section className="acs-invite-box">
          <h2>{w.inviteHeading}</h2>
          <form
            className="acs-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              submitInvite();
            }}
          >
            <input
              aria-label={w.inviteInputLabel}
              placeholder={w.invitePlaceholder}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            />
            <select
              aria-label={w.inviteRoleLabel}
              value={inviteRole}
              onChange={(e) =>
                setInviteRole(
                  e.target.value as "collaborator" | "reviewer" | "admin",
                )
              }
            >
              <option value="collaborator">{w.roleCollab}</option>
              <option value="reviewer">{w.roleReviewer}</option>
              <option value="admin">{w.roleAdmin}</option>
            </select>
            <div className="row acs-invite-toggles">
              <Toggle
                checkbox
                name={w.colDev}
                value={invDev}
                change={setInvDev}
              />
              <Toggle
                checkbox
                name={w.colLease}
                value={invLease}
                change={setInvLease}
              />
              {isOwner && inviteRole !== "reviewer" && (
                <Toggle
                  checkbox
                  name={w.colLive}
                  value={invLive}
                  change={setInvLive}
                />
              )}
              {inviteRole !== "reviewer" && (
                <Toggle
                  checkbox
                  name={w.colPub}
                  value={invPub}
                  change={setInvPub}
                />
              )}
            </div>
            <sakuga-button
              disabled={sendInvite.isPending}
              onClick={submitInvite}
            >
              <Plus /> {sendInvite.isPending ? w.sendingBtn : w.sendInvite}
            </sakuga-button>
          </form>
        </section>
      )}

      {q.data.pending_invites.length > 0 && (
        <section className="acs-pending">
          <h3>{w.pendingHeading}</h3>
          {q.data.pending_invites.map((inv) => (
            <div className="tool acs-pending-row" key={inv.invite_id}>
              <div>
                <strong>{inv.target_value}</strong>
                <small>
                  {ROLE_LABEL[inv.base_role]} · {inv.repos.join(", ")}
                </small>
              </div>
              {canManage && (
                <Button
                  variant="outline"
                  disabled={revokeInvite.isPending}
                  onClick={() => revokeInvite.mutate(inv.invite_id)}
                >
                  {w.revokeBtn}
                </Button>
              )}
            </div>
          ))}
        </section>
      )}
    </>
  );
}

function KeysPanel({ orgId, project }: { orgId: string; project: ProjectItem }) {
  const [issued, setIssued] = useState<LeaseResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [panelErr, setPanelErr] = useState("");
  const basePath = `orgs/${orgId}/projects/${project.repo}`;
  const q = useQuery({
    queryKey: ["bindings", orgId, project.repo],
    queryFn: ({ signal }) =>
      api<{ bindings: BindingItem[] }>(
        `${basePath}/bindings`,
        "GET",
        undefined,
        signal,
      ),
  });

  const mint = useMutation({
    mutationFn: (lane: "dev_test" | "prod") =>
      api<LeaseResponse>(`${basePath}/leases`, "POST", {
        lane,
        ttl_seconds: 3600,
        scopes: ["read", "write"],
      }),
    onSuccess: (res) => {
      setPanelErr("");
      setIssued(res);
      setCopied(false);
    },
    onError: (err: Error) => setPanelErr(err.message || w.noRole),
  });

  const revoke = useMutation({
    mutationFn: (leaseId: string) =>
      api(`orgs/${orgId}/leases/${leaseId}`, "DELETE"),
    onSuccess: () => {
      setPanelErr("");
      setIssued(null);
    },
    onError: (err: Error) => setPanelErr(err.message || w.unsaved),
  });

  if (q.isPending) return <p role="status">Loading…</p>;
  if (q.isError)
    return (
      <ErrorBanner
        message={(q.error as Error)?.message || w.error}
        onRetry={() => void q.refetch()}
      />
    );

  const canDevLease =
    project.role === "owner" ||
    project.permissions.working_key_lease ||
    project.permissions.dev_ledger_and_test_data;
  const canLiveLease =
    project.role === "owner" || project.permissions.live_app_data;

  return (
    <>
      <p>{w.keysIntro}</p>
      <ErrorBanner message={panelErr} onDismiss={() => setPanelErr("")} />
      {!q.data.bindings.length && <p>{w.noBindings}</p>}
      {q.data.bindings.map((b) => (
        <div className="tool" key={b.binding_id}>
          <small>
            {b.lane} · #{b.secret_fingerprint}
          </small>
          <h3>{b.target_ref}</h3>
        </div>
      ))}
      <div className="row actions">
        {canDevLease && (
          <sakuga-button
            disabled={mint.isPending}
            onClick={() => mint.mutate("dev_test")}
          >
            {w.createDevLease}
          </sakuga-button>
        )}
        {canLiveLease && (
          <Button
            variant="outline"
            disabled={mint.isPending}
            onClick={() => mint.mutate("prod")}
          >
            {w.createLiveLease}
          </Button>
        )}
      </div>
      {issued && (
        <div className="review acs-lease-card">
          <small>{w.leaseNote}</small>
          <div className="endpoint">
            <code>{issued.lease_token}</code>
            <button
              aria-label={w.copyLease}
              onClick={async () => {
                await navigator.clipboard?.writeText(issued.lease_token);
                setCopied(true);
              }}
            >
              {copied ? <Check /> : <Copy />}
            </button>
          </div>
          <Button
            variant="outline"
            disabled={revoke.isPending}
            onClick={() => revoke.mutate(issued.lease_id)}
          >
            {w.revokeBtn}
          </Button>
        </div>
      )}
    </>
  );
}

function ToolsPanel({ apps }: { apps: ConnectedApp[] }) {
  const statusMap = new Map(apps.map((a) => [a.app_name, a.status]));
  const toggleApp = useMutation({
    mutationFn: ({
      app_name,
      status,
    }: {
      app_name: string;
      status: "connected" | "not_linked";
    }) => api("me/apps", "POST", { app_name, status }),
    onSettled: () => client.invalidateQueries({ queryKey: ["me"] }),
  });

  return (
    <>
      <p>{w.tools}</p>
      <Endpoint />
      <h2>{w.appsHeading}</h2>
      {APP_LIST.map((appName) => {
        const connected = statusMap.get(appName) === "connected";
        return (
          <div className="person" key={appName}>
            <strong>{appName}</strong>
            <small>{connected ? "Connected" : "Not linked"}</small>
            <Toggle
              key={`${appName}-${connected}`}
              name={appName}
              value={connected}
              disabled={toggleApp.isPending}
              change={(next) =>
                toggleApp.mutate({
                  app_name: appName,
                  status: next ? "connected" : "not_linked",
                })
              }
            />
          </div>
        );
      })}
    </>
  );
}
