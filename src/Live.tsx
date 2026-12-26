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
  Building2,
  Check,
  Copy,
  ExternalLink,
  Github,
  GripVertical,
  KeyRound,
  LockKeyhole,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserMinus,
  Users,
  X,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./components/ui/tabs";
import { Button } from "./components/ui/button";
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

type UserSession = {
  authenticated: boolean;
  oauth_configured: boolean;
  github_repo_access?: boolean;
  user?: { handle: string; email?: string | null };
  default_org_id?: string | null;
  orgs?: OrgSummary[];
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
};

type LeasePolicy = {
  actions: string[];
  collections: string[];
  ttl_seconds: number;
};

type ScopeGroup = {
  group_id: string;
  org_id: string;
  name: string;
  description: string;
  base_role: "collaborator" | "reviewer" | "admin";
  dev_ledger_and_test_data: boolean;
  live_app_data: boolean;
  publisher: boolean;
  working_key_lease: boolean;
  lease_policy: LeasePolicy;
};

type TeamMember = {
  handle: string;
  email?: string | null;
  base_role: RoleName;
  projects: Record<
    string,
    {
      role: RoleName | null;
      group_id?: string | null;
      group_name?: string | null;
      lease_policy?: LeasePolicy;
      permissions: Permissions;
    }
  >;
};

type PendingInvite = {
  invite_id: string;
  target_value: string;
  repos: string[];
  base_role: RoleName;
  group_id?: string | null;
  group_name?: string | null;
  lease_policy?: LeasePolicy;
  dev_ledger_and_test_data: boolean;
  live_app_data: boolean;
  publisher: boolean;
  working_key_lease: boolean;
};

type TeamRoster = {
  org_id: string;
  groups: ScopeGroup[];
  members: TeamMember[];
  pending_invites: PendingInvite[];
};

type BindingItem = {
  binding_id: string;
  lane: "dev_test" | "prod";
  target_ref: string;
  secret_fingerprint: string;
  allowed_actions: string[];
  allowed_collections?: string[];
  upstream_url?: string;
};

type LeaseResponse = {
  lease_id: string;
  lease_token: string;
  expires_at: number;
  lane: "dev_test" | "prod";
  scopes: string[];
  collections?: string[];
};

type GovernanceState = {
  repo: string;
  default_branch?: string;
  private?: boolean;
  needs_reconnect?: boolean;
  ready: boolean;
  applied_via?: string;
  pr_url?: string | null;
  branch_protection_status?: string;
  checks: {
    pr_template: boolean;
    agents_governance: boolean;
    pr_review_workflow: boolean;
    adopter_check_workflow: boolean;
    visuals_workflows: boolean;
    branch_protection: boolean;
  };
};

type McpTokenResponse = {
  token: string;
  handle: string;
  mcp_url: string;
  expires_at: number;
  github_context_expires_at?: number | null;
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
  ["team", w.tabTeam, Users],
  ["keys", w.tabKeys, KeyRound],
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
      }>("me", "GET", undefined, signal),
    initialData: {
      user: initialSession.user!,
      default_org_id: initialSession.default_org_id,
      github_repo_access: initialSession.github_repo_access,
      orgs: initialSession.orgs ?? [],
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
  const [tab, setTab] = useState("team");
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
        <Tabs
          key={`${effectiveOrgId}:${project.repo}`}
          value={tab}
          onValueChange={setTab}
          className="layout"
        >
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
                setTab("team");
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
              onChange={(e) => {
                setSelectedRepo(e.target.value);
                setTab("team");
              }}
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
                {[
                  project.permissions.dev_ledger_and_test_data && w.colDev,
                  project.permissions.working_key_lease && w.colLease,
                  project.permissions.live_app_data && w.colLive,
                  project.permissions.publisher && w.colPub,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </section>
          </aside>

          <article>
            <small>
              {activeOrg?.name} / {project.repo}
            </small>
            <TabsContent value="team">
              <h1>{w.tabTeam}</h1>
              <TeamPanel
                key={JSON.stringify([effectiveOrgId, project.repo])}
                orgId={effectiveOrgId}
                orgName={activeOrg?.name ?? effectiveOrgId}
                project={project}
                viewerRole={activeOrg?.base_role ?? project.role}
              />
            </TabsContent>
            <TabsContent value="keys">
              <h1>{w.tabKeys}</h1>
              <KeysPanel
                key={JSON.stringify([effectiveOrgId, project.repo])}
                orgId={effectiveOrgId}
                project={project}
                onSwitchToTeam={() => setTab("team")}
              />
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

function formatTtlLabel(sec: number): string {
  if (sec <= 900) return w.ttl15m;
  if (sec <= 3600) return w.ttl1h;
  if (sec <= 14400) return w.ttl4h;
  return w.ttl24h;
}

function TeamPanel({
  orgId,
  orgName,
  project,
  viewerRole,
}: {
  orgId: string;
  orgName: string;
  project: ProjectItem;
  viewerRole: RoleName;
}) {
  const [target, setTarget] = useState("");
  const [inviteGroupId, setInviteGroupId] = useState("");
  const [inviteRole, setInviteRole] = useState<"collaborator" | "reviewer" | "admin">("collaborator");
  const [invDev, setInvDev] = useState(true);
  const [invLease, setInvLease] = useState(true);
  const [invLive, setInvLive] = useState(false);
  const [invPub, setInvPub] = useState(false);
  const [invCols, setInvCols] = useState("dev_memory, test_*");
  const [invRead, setInvRead] = useState(true);
  const [invWrite, setInvWrite] = useState(true);
  const [invEdit, setInvEdit] = useState(true);
  const [invDelete, setInvDelete] = useState(false);
  const [invTtl, setInvTtl] = useState(3600);

  const [groupFormOpen, setGroupFormOpen] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [grpName, setGrpName] = useState("");
  const [grpRole, setGrpRole] = useState<"collaborator" | "reviewer" | "admin">("collaborator");
  const [grpDev, setGrpDev] = useState(true);
  const [grpLease, setGrpLease] = useState(true);
  const [grpLive, setGrpLive] = useState(false);
  const [grpPub, setGrpPub] = useState(false);
  const [grpCols, setGrpCols] = useState("dev_memory, test_*");
  const [grpRead, setGrpRead] = useState(true);
  const [grpWrite, setGrpWrite] = useState(true);
  const [grpEdit, setGrpEdit] = useState(true);
  const [grpDelete, setGrpDelete] = useState(false);
  const [grpTtl, setGrpTtl] = useState(3600);

  const [draggingHandle, setDraggingHandle] = useState<string | null>(null);
  const [dropTargetGroupId, setDropTargetGroupId] = useState<string | null>(null);

  const [editingMemberHandle, setEditingMemberHandle] = useState<string | null>(null);
  const [mCols, setMCols] = useState("*");
  const [mRead, setMRead] = useState(true);
  const [mWrite, setMWrite] = useState(true);
  const [mEdit, setMEdit] = useState(true);
  const [mDelete, setMDelete] = useState(false);
  const [mTtl, setMTtl] = useState(3600);

  const [panelErr, setPanelErr] = useState("");
  const [govMsg, setGovMsg] = useState("");
  const [removeTarget, setRemoveTarget] = useState("");
  const removalDialog = useRef<HTMLDialogElement>(null);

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

  const govKey = ["governance", orgId, project.repo];
  const govQ = useQuery({
    queryKey: govKey,
    queryFn: ({ signal }) =>
      api<GovernanceState>(
        `orgs/${orgId}/projects/${project.repo}/governance`,
        "GET",
        undefined,
        signal,
      ),
  });

  const applyGov = useMutation({
    mutationFn: () =>
      api<GovernanceState>(
        `orgs/${orgId}/projects/${project.repo}/governance/apply`,
        "POST",
        { strict: true },
      ),
    onSuccess: (res) => {
      setPanelErr("");
      setGovMsg(
        res.branch_protection_status === "plan_gated"
          ? w.governancePlanGatedNote
          : res.pr_url || res.branch_protection_status === "pending_merge"
            ? w.governanceNeedsReview
            : res.ready
              ? w.governanceAppliedMsg
              : w.governanceUnconfirmed,
      );
      void client.invalidateQueries({ queryKey: govKey });
    },
    onError: (err: Error) => {
      setGovMsg("");
      setPanelErr(err.message || w.unsaved);
    },
  });

  const togglePerm = useMutation({
    mutationFn: ({
      handle,
      patch,
    }: {
      handle: string;
      patch: Record<string, unknown>;
    }) =>
      api(
        `orgs/${orgId}/projects/${project.repo}/permissions/${handle}`,
        "PATCH",
        patch,
      ),
    onSuccess: () => {
      setPanelErr("");
      setEditingMemberHandle(null);
    },
    onError: (err: Error) => setPanelErr(err.message || w.unsaved),
    onSettled: () => {
      void client.invalidateQueries({ queryKey });
      void client.invalidateQueries({ queryKey: ["projects", orgId] });
      void client.invalidateQueries({ queryKey: ["bindings", orgId, project.repo] });
    },
  });

  const saveGroup = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      editingGroupId
        ? api(`orgs/${orgId}/groups/${editingGroupId}`, "PATCH", payload)
        : api(`orgs/${orgId}/groups`, "POST", payload),
    onSuccess: () => {
      setPanelErr("");
      setGroupFormOpen(false);
      setEditingGroupId(null);
    },
    onError: (err: Error) => setPanelErr(err.message || w.unsaved),
    onSettled: () => {
      void client.invalidateQueries({ queryKey });
      void client.invalidateQueries({ queryKey: ["projects", orgId] });
    },
  });

  const deleteGroup = useMutation({
    mutationFn: (groupId: string) =>
      api(`orgs/${orgId}/groups/${groupId}`, "DELETE"),
    onSuccess: () => setPanelErr(""),
    onError: (err: Error) => setPanelErr(err.message || w.unsaved),
    onSettled: () => {
      void client.invalidateQueries({ queryKey });
      void client.invalidateQueries({ queryKey: ["projects", orgId] });
    },
  });

  const sendInvite = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      api(`orgs/${orgId}/invites`, "POST", payload),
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

  const removeMember = useMutation({
    mutationFn: (handle: string) =>
      api(`orgs/${orgId}/members/${encodeURIComponent(handle)}`, "DELETE"),
    onSuccess: (_, handle) => {
      removalDialog.current?.close();
      if (editingMemberHandle === handle) setEditingMemberHandle(null);
      client.setQueryData<TeamRoster>(queryKey, (roster) =>
        roster && { ...roster, members: roster.members.filter((m) => m.handle !== handle) },
      );
      void client.invalidateQueries({ queryKey: ["team", orgId] });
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

  const groups = q.data.groups ?? [];

  function openNewGroupForm() {
    setEditingGroupId(null);
    setGrpName("");
    setGrpRole("collaborator");
    setGrpDev(true);
    setGrpLease(true);
    setGrpLive(false);
    setGrpPub(false);
    setGrpCols("dev_memory, test_*");
    setGrpRead(true);
    setGrpWrite(true);
    setGrpEdit(true);
    setGrpDelete(false);
    setGrpTtl(3600);
    setPanelErr("");
    setGroupFormOpen(true);
  }

  function openEditGroupForm(g: ScopeGroup) {
    setEditingGroupId(g.group_id);
    setGrpName(g.name);
    setGrpRole(g.base_role);
    setGrpDev(g.dev_ledger_and_test_data);
    setGrpLease(g.working_key_lease);
    setGrpLive(g.live_app_data);
    setGrpPub(g.publisher);
    setGrpCols((g.lease_policy.collections ?? ["*"]).join(", "));
    const acts = new Set(g.lease_policy.actions ?? ["read"]);
    setGrpRead(acts.has("read"));
    setGrpWrite(acts.has("write"));
    setGrpEdit(acts.has("edit"));
    setGrpDelete(acts.has("delete"));
    setGrpTtl(g.lease_policy.ttl_seconds || 3600);
    setPanelErr("");
    setGroupFormOpen(true);
  }

  function submitGroupForm() {
    if (saveGroup.isPending) return;
    if (!grpName.trim()) {
      setPanelErr(w.groupNameEmptyError);
      return;
    }
    const cols = splitCollections(grpCols);
    if (!cols.length) {
      setPanelErr(w.leaseCollectionsEmptyError);
      return;
    }
    const actions: string[] = [];
    if (grpRole === "reviewer") {
      actions.push("read");
    } else {
      if (grpRead) actions.push("read");
      if (grpWrite) actions.push("write");
      if (grpEdit) actions.push("edit");
      if (grpDelete) actions.push("delete");
    }
    if (!actions.length) {
      setPanelErr(w.leaseScopeEmptyError);
      return;
    }
    setPanelErr("");
    saveGroup.mutate({
      name: grpName.trim(),
      base_role: grpRole,
      dev_ledger_and_test_data: grpDev,
      working_key_lease: grpLease,
      live_app_data: isOwner && grpRole !== "reviewer" ? grpLive : false,
      publisher: grpRole === "reviewer" ? false : grpPub,
      lease_collections: cols,
      lease_actions: actions,
      lease_ttl_seconds: grpTtl,
    });
  }

  function submitMemberLease(m: TeamMember, effectiveRole: RoleName) {
    if (togglePerm.isPending) return;
    const cols = splitCollections(mCols);
    if (!cols.length) {
      setPanelErr(w.leaseCollectionsEmptyError);
      return;
    }
    const actions: string[] = [];
    if (effectiveRole === "reviewer") {
      actions.push("read");
    } else {
      if (mRead) actions.push("read");
      if (mWrite) actions.push("write");
      if (mEdit) actions.push("edit");
      if (mDelete) actions.push("delete");
    }
    if (!actions.length) {
      setPanelErr(w.leaseScopeEmptyError);
      return;
    }
    setPanelErr("");
    togglePerm.mutate({
      handle: m.handle,
      patch: {
        group_id: "",
        lease_collections: cols,
        lease_actions: actions,
        lease_ttl_seconds: mTtl,
      },
    });
  }

  function submitInvite() {
    if (sendInvite.isPending) return;
    if (!target.trim()) {
      setPanelErr(w.inviteEmptyError);
      return;
    }
    if (inviteGroupId) {
      setPanelErr("");
      sendInvite.mutate({
        github_handle_or_email: target.trim(),
        repos: [project.repo],
        group_id: inviteGroupId,
      });
      return;
    }
    const cols = splitCollections(invCols);
    if (!cols.length) {
      setPanelErr(w.leaseCollectionsEmptyError);
      return;
    }
    const actions: string[] = [];
    if (inviteRole === "reviewer") {
      actions.push("read");
    } else {
      if (invRead) actions.push("read");
      if (invWrite) actions.push("write");
      if (invEdit) actions.push("edit");
      if (invDelete) actions.push("delete");
    }
    if (!actions.length) {
      setPanelErr(w.leaseScopeEmptyError);
      return;
    }
    setPanelErr("");
    sendInvite.mutate({
      github_handle_or_email: target.trim(),
      repos: [project.repo],
      base_role: inviteRole,
      dev_ledger_and_test_data: invDev,
      working_key_lease: invLease,
      live_app_data: isOwner && inviteRole !== "reviewer" ? invLive : false,
      publisher: inviteRole === "reviewer" ? false : invPub,
      lease_collections: cols,
      lease_actions: actions,
      lease_ttl_seconds: invTtl,
    });
  }

  function assignMemberGroup(handle: string, targetGroupId: string) {
    if (!canManage || togglePerm.isPending) return;
    setDraggingHandle(null);
    setDropTargetGroupId(null);
    togglePerm.mutate({
      handle,
      patch: { group_id: targetGroupId },
    });
  }

  const nonOwnerMembers = q.data.members.filter((m) => {
    const proj = m.projects[project.repo];
    return proj && proj.role !== "owner";
  });

  function renderDraggableChip(m: TeamMember, currentGroupId: string) {
    const canDrag = canManage && !togglePerm.isPending;
    return (
      <div
        key={m.handle}
        className="acs-drag-chip"
        draggable={canDrag}
        onDragStart={(e) => {
          if (!canDrag) return;
          setDraggingHandle(m.handle);
          e.dataTransfer.setData("text/plain", m.handle);
          e.dataTransfer.effectAllowed = "move";
        }}
        onDragEnd={() => {
          setDraggingHandle(null);
          setDropTargetGroupId(null);
        }}
      >
        <span className="acs-chip-handle">
          <GripVertical aria-hidden="true" />@{m.handle}
        </span>
        {canManage && (
          <select
            aria-label={`${m.handle} ${w.moveGroupLabel}`}
            value={currentGroupId}
            disabled={togglePerm.isPending}
            onChange={(e) => assignMemberGroup(m.handle, e.target.value)}
          >
            <option value="">{w.customGroupLabel}</option>
            {groups.map((g) => (
              <option key={g.group_id} value={g.group_id}>
                {g.name}
              </option>
            ))}
          </select>
        )}
      </div>
    );
  }

  return (
    <>
      <p>{w.managed}</p>
      <ErrorBanner message={panelErr} onDismiss={() => setPanelErr("")} />
      {govMsg && (
        <div className="acs-success-banner" role="status">
          <Check aria-hidden="true" />
          <span>{govMsg}</span>
        </div>
      )}

      <section className="acs-gov-card">
        <div className="acs-section-head">
          <div>
            <h2>{w.governanceHeading}</h2>
            <p>{w.governanceIntro}</p>
          </div>
          {govQ.data && (
            <span className={govQ.data.ready ? "acs-pill ok" : "acs-pill"}>
              {govQ.data.ready ? w.governanceReadyBadge : w.governanceSetupBadge}
            </span>
          )}
        </div>
        {govQ.isPending ? (
          <p className="acs-muted-note" role="status">
            {w.checking}
          </p>
        ) : govQ.data?.needs_reconnect ? (
          <div className="acs-reconnect-box">
            <p>{w.govReconnectMsg}</p>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                window.location.href = "/api/workspace/login";
              }}
            >
              {w.reconnectGithubBtn}
            </Button>
          </div>
        ) : govQ.data ? (
          <>
            <div className="row acs-pills">
              {(
                [
                  [w.govCheckPrTemplate, govQ.data.checks.pr_template],
                  [w.govCheckAgentsRules, govQ.data.checks.agents_governance],
                  [w.govCheckPrReview, govQ.data.checks.pr_review_workflow],
                  [w.govCheckAdopterGate, govQ.data.checks.adopter_check_workflow],
                  [w.govCheckVisuals, govQ.data.checks.visuals_workflows],
                  [w.govCheckBranchProt, govQ.data.checks.branch_protection],
                ] as const
              ).map(([label, ok]) => (
                <span className={ok ? "acs-pill ok" : "acs-pill"} key={label}>
                  {ok ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}
                  {label}
                </span>
              ))}
            </div>
            {(govQ.data.pr_url || (applyGov.data?.repo === project.repo && applyGov.data.pr_url)) && (
              <p className="acs-muted-note">
                <a
                  className="acs-guide-link"
                  href={govQ.data.pr_url ?? applyGov.data?.pr_url ?? undefined}
                  target="_blank"
                  rel="noreferrer"
                >
                  <span>{w.governanceOpenPrLink}</span>
                  <ExternalLink aria-hidden="true" />
                </a>
              </p>
            )}
            {canManage && (
              <div className="row actions">
                <Button
                  type="button"
                  variant="outline"
                  disabled={applyGov.isPending}
                  onClick={() => applyGov.mutate()}
                >
                  {applyGov.isPending
                    ? w.governanceApplyingBtn
                    : w.governanceApplyBtn}
                </Button>
              </div>
            )}
          </>
        ) : govQ.isError ? (
          <div className="acs-reconnect-box">
            <p>{w.govReconnectMsg}</p>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                window.location.href = "/api/workspace/login";
              }}
            >
              {w.reconnectGithubBtn}
            </Button>
          </div>
        ) : null}
      </section>

      <section className="acs-groups-section">
        <div className="acs-section-head">
          <div>
            <h2>{w.groupsHeading}</h2>
            <p>{w.groupsIntro}</p>
          </div>
          {canManage && (
            <sakuga-button
              disabled={saveGroup.isPending}
              onClick={openNewGroupForm}
            >
              <Plus /> {w.newGroupBtn}
            </sakuga-button>
          )}
        </div>

        {groupFormOpen && canManage && (
          <div className="acs-group-editor">
            <h3>{editingGroupId ? w.editGroupHeading : w.createGroupHeading}</h3>
            <form
              className="acs-form"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                submitGroupForm();
              }}
            >
              <label htmlFor="grp-name">{w.groupNameLabel}</label>
              <input
                id="grp-name"
                placeholder={w.groupNamePlaceholder}
                value={grpName}
                onChange={(e) => setGrpName(e.target.value)}
              />

              <label htmlFor="grp-role">{w.groupRoleLabel}</label>
              <select
                id="grp-role"
                value={grpRole}
                onChange={(e) =>
                  setGrpRole(
                    e.target.value as "collaborator" | "reviewer" | "admin",
                  )
                }
              >
                <option value="collaborator">{w.roleCollab}</option>
                <option value="reviewer">{w.roleReviewer}</option>
                <option value="admin">{w.roleAdmin}</option>
              </select>

              <small>{w.groupSwitchesLabel}</small>
              <div className="row acs-invite-toggles">
                <Toggle
                  checkbox
                  name={w.colDev}
                  value={grpDev}
                  change={setGrpDev}
                />
                <Toggle
                  checkbox
                  name={w.colLease}
                  value={grpLease}
                  change={setGrpLease}
                />
                {isOwner && grpRole !== "reviewer" && (
                  <Toggle
                    checkbox
                    name={w.colLive}
                    value={grpLive}
                    change={setGrpLive}
                  />
                )}
                {grpRole !== "reviewer" && (
                  <Toggle
                    checkbox
                    name={w.colPub}
                    value={grpPub}
                    change={setGrpPub}
                  />
                )}
              </div>

              <label htmlFor="grp-collections">{w.leaseCollectionsLabel}</label>
              <input
                id="grp-collections"
                placeholder={w.leaseCollectionsPlaceholder}
                value={grpCols}
                onChange={(e) => setGrpCols(e.target.value)}
              />

              <small>{w.leaseScopesLabel}</small>
              {grpRole === "reviewer" ? (
                <p className="acs-muted-note">{w.reviewerReadOnlyNote}</p>
              ) : (
                <div className="row acs-invite-toggles">
                  <Toggle
                    checkbox
                    name={w.scopeRead}
                    value={grpRead}
                    change={setGrpRead}
                  />
                  <Toggle
                    checkbox
                    name={w.scopeWrite}
                    value={grpWrite}
                    change={setGrpWrite}
                  />
                  <Toggle
                    checkbox
                    name={w.scopeEdit}
                    value={grpEdit}
                    change={setGrpEdit}
                  />
                  <Toggle
                    checkbox
                    name={w.scopeDelete}
                    value={grpDelete}
                    change={setGrpDelete}
                  />
                </div>
              )}

              <label htmlFor="grp-ttl">{w.leaseDurationLabel}</label>
              <select
                id="grp-ttl"
                value={grpTtl}
                onChange={(e) => setGrpTtl(Number(e.target.value))}
              >
                <option value={900}>{w.ttl15m}</option>
                <option value={3600}>{w.ttl1h}</option>
                <option value={14400}>{w.ttl4h}</option>
                <option value={86400}>{w.ttl24h}</option>
              </select>

              <div className="row actions">
                <sakuga-button
                  disabled={saveGroup.isPending}
                  onClick={submitGroupForm}
                >
                  {saveGroup.isPending ? w.savingBtn : w.groupSaveBtn}
                </sakuga-button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={saveGroup.isPending}
                  onClick={() => {
                    setGroupFormOpen(false);
                    setEditingGroupId(null);
                  }}
                >
                  {w.cancelBtn}
                </Button>
              </div>
            </form>
          </div>
        )}

        <div className="acs-groups-grid">
          {groups.map((g) => {
            const membersInGroup = nonOwnerMembers.filter(
              (m) => m.projects[project.repo]?.group_id === g.group_id,
            );
            const dropActive = dropTargetGroupId === g.group_id;
            const groupLocked =
              !canManage || (g.live_app_data && !isOwner) || deleteGroup.isPending;
            return (
              <div
                key={g.group_id}
                className={
                  dropActive ? "acs-group-card drop-active" : "acs-group-card"
                }
                onDragOver={(e) => {
                  if (!canManage) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (dropTargetGroupId !== g.group_id) {
                    setDropTargetGroupId(g.group_id);
                  }
                }}
                onDragLeave={() => {
                  if (dropTargetGroupId === g.group_id) {
                    setDropTargetGroupId(null);
                  }
                }}
                onDrop={(e) => {
                  if (!canManage) return;
                  e.preventDefault();
                  const h =
                    e.dataTransfer.getData("text/plain") || draggingHandle;
                  if (h) assignMemberGroup(h, g.group_id);
                }}
              >
                <div className="acs-group-head">
                  <div>
                    <strong>{g.name}</strong>
                    <small>
                      {ROLE_LABEL[g.base_role]} ·{" "}
                      {formatTtlLabel(g.lease_policy.ttl_seconds)}
                    </small>
                  </div>
                  {canManage && (
                    <div className="acs-side-actions">
                      <button
                        type="button"
                        className="acs-mini-btn"
                        disabled={groupLocked}
                        onClick={() => openEditGroupForm(g)}
                      >
                        <Pencil /> {w.groupEditBtn}
                      </button>
                      <button
                        type="button"
                        className="acs-mini-btn"
                        disabled={groupLocked}
                        onClick={() => deleteGroup.mutate(g.group_id)}
                      >
                        <Trash2 /> {w.groupDeleteBtn}
                      </button>
                    </div>
                  )}
                </div>

                <div className="row acs-pills">
                  {(g.lease_policy.collections ?? ["*"]).map((c) => (
                    <span className="acs-pill ok" key={c}>
                      {w.collectionsLabel}: {c}
                    </span>
                  ))}
                  {g.lease_policy.actions.map((a) => (
                    <span className="acs-pill" key={a}>
                      {a}
                    </span>
                  ))}
                </div>

                <div className="acs-drop-zone">
                  {membersInGroup.length === 0 ? (
                    <small className="acs-drop-hint">{w.emptyGroupDrop}</small>
                  ) : (
                    membersInGroup.map((m) =>
                      renderDraggableChip(m, g.group_id),
                    )
                  )}
                </div>
              </div>
            );
          })}

          <div
            className={
              dropTargetGroupId === "__custom__"
                ? "acs-group-card custom drop-active"
                : "acs-group-card custom"
            }
            onDragOver={(e) => {
              if (!canManage) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (dropTargetGroupId !== "__custom__") {
                setDropTargetGroupId("__custom__");
              }
            }}
            onDragLeave={() => {
              if (dropTargetGroupId === "__custom__") {
                setDropTargetGroupId(null);
              }
            }}
            onDrop={(e) => {
              if (!canManage) return;
              e.preventDefault();
              const h = e.dataTransfer.getData("text/plain") || draggingHandle;
              if (h) assignMemberGroup(h, "");
            }}
          >
            <div className="acs-group-head">
              <div>
                <strong>{w.customGroupLabel}</strong>
                <small>{w.customGroupHint}</small>
              </div>
            </div>
            <div className="acs-drop-zone">
              {nonOwnerMembers.filter(
                (m) => !m.projects[project.repo]?.group_id,
              ).length === 0 ? (
                <small className="acs-drop-hint">{w.emptyGroupDrop}</small>
              ) : (
                nonOwnerMembers
                  .filter((m) => !m.projects[project.repo]?.group_id)
                  .map((m) => renderDraggableChip(m, ""))
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="acs-key-section">
        <h2>{w.teammatesHeading}</h2>
        {removeMember.isSuccess && (
          <div className="acs-success-banner" role="status">
            <Check aria-hidden="true" />
            <span>{w.memberRemoved.replace("{handle}", removeTarget).replace("{org}", orgName)}</span>
          </div>
        )}
        <dialog
          ref={removalDialog}
          className="acs-dialog acs-remove-dialog"
          aria-labelledby="remove-member-title"
          aria-describedby="remove-member-impact"
          onCancel={(event) => {
            if (removeMember.isPending) event.preventDefault();
          }}
        >
          <h2 id="remove-member-title">
            {w.removeMemberTitle.replace("{handle}", removeTarget).replace("{org}", orgName)}
          </h2>
          <div id="remove-member-impact">
            <p>{w.removeMemberImpact}</p>
            <p>{w.removeMemberBoundary}</p>
          </div>
          {removeMember.isError && (
            <ErrorBanner message={removeMember.error.message || w.unsaved} />
          )}
          <div className="row actions">
            <Button
              type="button"
              variant="outline"
              disabled={removeMember.isPending}
              onClick={() => removalDialog.current?.close()}
            >
              {w.cancelBtn}
            </Button>
            <button
              type="button"
              className="acs-confirm-remove"
              disabled={removeMember.isPending}
              onClick={() => removeMember.mutate(removeTarget)}
            >
              {removeMember.isPending ? w.removingMember : w.removeMemberConfirm}
            </button>
          </div>
        </dialog>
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
          const memberIsOwner = m.base_role === "owner";
          const memberIsReviewer = (proj.role ?? m.base_role) === "reviewer";
          const canRemove = isOwner || m.base_role === "collaborator" || m.base_role === "reviewer";
          const perms = proj.permissions;
          const policy = proj.lease_policy ?? {
            actions: ["read", "write", "edit"],
            collections: ["*"],
            ttl_seconds: 3600,
          };
          const rowLocked = !canManage || memberIsOwner || togglePerm.isPending;
          const isEditingThis = editingMemberHandle === m.handle;

          return (
            <div className="acs-member-block" key={m.handle}>
              <div className="person acs-team-grid">
                <strong>
                  @{m.handle}
                  <small>
                    {proj.role ? ROLE_LABEL[proj.role] : w.unassignedRole}
                    {proj.group_name ? ` · ${proj.group_name}` : ""}
                  </small>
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
                  disabled={
                    !isOwner ||
                    memberIsOwner ||
                    memberIsReviewer ||
                    togglePerm.isPending
                  }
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

              <div className="acs-member-lease-bar">
                {memberIsOwner ? (
                  <span className="acs-pill ok">{w.ownerFullBadge}</span>
                ) : (
                  <>
                    <div className="row acs-pills">
                      {(policy.collections ?? ["*"]).map((c) => (
                        <span className="acs-pill ok" key={c}>
                          {w.collectionsLabel}: {c}
                        </span>
                      ))}
                      {policy.actions.map((a) => (
                        <span className="acs-pill" key={a}>
                          {a}
                        </span>
                      ))}
                      <span className="acs-pill">
                        {formatTtlLabel(policy.ttl_seconds)}
                      </span>
                    </div>
                    {canManage && (
                      <div className="acs-side-actions">
                        <select
                          aria-label={`${m.handle} ${w.moveGroupLabel}`}
                          value={proj.group_id ?? ""}
                          disabled={togglePerm.isPending}
                          onChange={(e) =>
                            assignMemberGroup(m.handle, e.target.value)
                          }
                        >
                          <option value="">{w.customGroupLabel}</option>
                          {groups.map((g) => (
                            <option key={g.group_id} value={g.group_id}>
                              {g.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="acs-mini-btn"
                          onClick={() => {
                            if (isEditingThis) {
                              setEditingMemberHandle(null);
                              return;
                            }
                            setEditingMemberHandle(m.handle);
                            setMCols((policy.collections ?? ["*"]).join(", "));
                            const acts = new Set(policy.actions);
                            setMRead(acts.has("read"));
                            setMWrite(acts.has("write"));
                            setMEdit(acts.has("edit"));
                            setMDelete(acts.has("delete"));
                            setMTtl(policy.ttl_seconds || 3600);
                          }}
                        >
                          <KeyRound /> {w.editLeaseBtn}
                        </button>
                        {canRemove && (
                          <button
                            type="button"
                            className="acs-mini-btn acs-remove-member"
                            aria-label={`${w.removeMember} @${m.handle}`}
                            disabled={togglePerm.isPending || removeMember.isPending}
                            onClick={() => {
                              removeMember.reset();
                              setRemoveTarget(m.handle);
                              removalDialog.current?.showModal();
                            }}
                          >
                            <UserMinus aria-hidden="true" /> {w.removeMember}
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>

              {isEditingThis && !memberIsOwner && canManage && (
                <div className="acs-member-lease-editor">
                  <div className="acs-form">
                    <label htmlFor={`m-cols-${m.handle}`}>
                      {w.leaseCollectionsLabel}
                    </label>
                    <input
                      id={`m-cols-${m.handle}`}
                      value={mCols}
                      onChange={(e) => setMCols(e.target.value)}
                    />
                    <small>{w.leaseScopesLabel}</small>
                    {memberIsReviewer ? (
                      <p className="acs-muted-note">{w.reviewerReadOnlyNote}</p>
                    ) : (
                      <div className="row acs-invite-toggles">
                        <Toggle
                          checkbox
                          name={w.scopeRead}
                          value={mRead}
                          change={setMRead}
                        />
                        <Toggle
                          checkbox
                          name={w.scopeWrite}
                          value={mWrite}
                          change={setMWrite}
                        />
                        <Toggle
                          checkbox
                          name={w.scopeEdit}
                          value={mEdit}
                          change={setMEdit}
                        />
                        <Toggle
                          checkbox
                          name={w.scopeDelete}
                          value={mDelete}
                          change={setMDelete}
                        />
                      </div>
                    )}
                    <label htmlFor={`m-ttl-${m.handle}`}>
                      {w.leaseDurationLabel}
                    </label>
                    <select
                      id={`m-ttl-${m.handle}`}
                      value={mTtl}
                      onChange={(e) => setMTtl(Number(e.target.value))}
                    >
                      <option value={900}>{w.ttl15m}</option>
                      <option value={3600}>{w.ttl1h}</option>
                      <option value={14400}>{w.ttl4h}</option>
                      <option value={86400}>{w.ttl24h}</option>
                    </select>
                  </div>
                  <div className="row actions">
                    <sakuga-button
                      disabled={togglePerm.isPending}
                      onClick={() => submitMemberLease(m, proj.role ?? m.base_role)}
                    >
                      {togglePerm.isPending ? w.savingBtn : w.saveLeaseBtn}
                    </sakuga-button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setEditingMemberHandle(null)}
                    >
                      {w.cancelBtn}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </section>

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
            <label htmlFor="invite-group">{w.inviteScopeModeLabel}</label>
            <select
              id="invite-group"
              value={inviteGroupId}
              onChange={(e) => setInviteGroupId(e.target.value)}
            >
              <option value="">{w.customScopeOption}</option>
              {groups.map((g) => (
                <option key={g.group_id} value={g.group_id}>
                  {g.name} ({ROLE_LABEL[g.base_role]})
                </option>
              ))}
            </select>

            {!inviteGroupId && (
              <>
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

                <label htmlFor="invite-cols">{w.leaseCollectionsLabel}</label>
                <input
                  id="invite-cols"
                  placeholder={w.leaseCollectionsPlaceholder}
                  value={invCols}
                  onChange={(e) => setInvCols(e.target.value)}
                />

                <small>{w.leaseScopesLabel}</small>
                {inviteRole === "reviewer" ? (
                  <p className="acs-muted-note">{w.reviewerReadOnlyNote}</p>
                ) : (
                  <div className="row acs-invite-toggles">
                    <Toggle
                      checkbox
                      name={w.scopeRead}
                      value={invRead}
                      change={setInvRead}
                    />
                    <Toggle
                      checkbox
                      name={w.scopeWrite}
                      value={invWrite}
                      change={setInvWrite}
                    />
                    <Toggle
                      checkbox
                      name={w.scopeEdit}
                      value={invEdit}
                      change={setInvEdit}
                    />
                    <Toggle
                      checkbox
                      name={w.scopeDelete}
                      value={invDelete}
                      change={setInvDelete}
                    />
                  </div>
                )}

                <label htmlFor="invite-ttl">{w.leaseDurationLabel}</label>
                <select
                  id="invite-ttl"
                  value={invTtl}
                  onChange={(e) => setInvTtl(Number(e.target.value))}
                >
                  <option value={900}>{w.ttl15m}</option>
                  <option value={3600}>{w.ttl1h}</option>
                  <option value={14400}>{w.ttl4h}</option>
                  <option value={86400}>{w.ttl24h}</option>
                </select>
              </>
            )}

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
                  {ROLE_LABEL[inv.base_role]}
                  {inv.group_name ? ` · ${inv.group_name}` : ""} ·{" "}
                  {inv.repos.join(", ")}
                </small>
                {inv.lease_policy && (
                  <div className="row acs-pills">
                    {(inv.lease_policy.collections ?? ["*"]).map((c) => (
                      <span className="acs-pill ok" key={c}>
                        {w.collectionsLabel}: {c}
                      </span>
                    ))}
                    {inv.lease_policy.actions.map((a) => (
                      <span className="acs-pill" key={a}>
                        {a}
                      </span>
                    ))}
                  </div>
                )}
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

function splitCollections(raw: string): string[] {
  return raw
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
}

function KeysPanel({
  orgId,
  project,
  onSwitchToTeam,
}: {
  orgId: string;
  project: ProjectItem;
  onSwitchToTeam: () => void;
}) {
  const [lane, setLane] = useState<"dev_test" | "prod">("dev_test");
  const [targetRef, setTargetRef] = useState("");
  const [upstreamUrl, setUpstreamUrl] = useState("");
  const [upstreamSecret, setUpstreamSecret] = useState("");
  const [allowedCollections, setAllowedCollections] = useState(
    "dev_memory, dev_decisions, test_*",
  );
  const [allowRead, setAllowRead] = useState(true);
  const [allowWrite, setAllowWrite] = useState(true);
  const [allowEdit, setAllowEdit] = useState(true);
  const [allowDelete, setAllowDelete] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");

  const [issued, setIssued] = useState<LeaseResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [mcpConfig, setMcpConfig] = useState<McpTokenResponse | null>(null);
  const [copiedSnippet, setCopiedSnippet] = useState("");
  const [panelErr, setPanelErr] = useState("");

  const basePath = `orgs/${orgId}/projects/${project.repo}`;
  const queryKey = ["bindings", orgId, project.repo];
  const q = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      api<{ bindings: BindingItem[]; review_tools_available?: boolean }>(
        `${basePath}/bindings`,
        "GET",
        undefined,
        signal,
      ),
  });

  const teamQ = useQuery({
    queryKey: ["team", orgId, project.repo],
    queryFn: ({ signal }) =>
      api<TeamRoster>(
        `orgs/${orgId}/team?repo=${encodeURIComponent(project.repo)}`,
        "GET",
        undefined,
        signal,
      ),
  });

  const issueMcpToken = useMutation({
    mutationFn: () => api<McpTokenResponse>("me/mcp-token", "POST", {}),
    onSuccess: (res) => {
      setPanelErr("");
      setMcpConfig(res);
      setCopiedSnippet("");
    },
    onError: (err: Error) => setPanelErr(err.message || w.unsaved),
  });

  const saveBinding = useMutation({
    mutationFn: ({
      allowedActions,
      cols,
    }: {
      allowedActions: string[];
      cols: string[];
    }) =>
      api<BindingItem>(`${basePath}/bindings`, "POST", {
        lane,
        target_ref: targetRef.trim(),
        upstream_secret: upstreamSecret.trim(),
        upstream_url: upstreamUrl.trim(),
        allowed_actions: allowedActions,
        allowed_collections: cols,
      }),
    onSuccess: () => {
      setPanelErr("");
      setSavedMsg(w.bindingSavedMsg);
      setUpstreamSecret("");
      void client.invalidateQueries({ queryKey });
    },
    onError: (err: Error) => {
      setSavedMsg("");
      setPanelErr(err.message || w.unsaved);
    },
  });

  const mintAuto = useMutation({
    mutationFn: (targetLane: "dev_test" | "prod") =>
      api<LeaseResponse>(`${basePath}/leases/auto`, "POST", {
        lane: targetLane,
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

  const isOwner = project.role === "owner";
  const canConfigureKeys = isOwner || project.role === "admin";
  const bindings = q.data.bindings;
  const reviewTools = q.data.review_tools_available !== true
    ? { icon: AlertCircle, title: w.reviewToolsMissing, detail: w.reviewToolsMissingDetail, tone: "unknown" }
    : project.role === "reviewer"
      ? { icon: LockKeyhole, title: w.reviewToolsReadOnly, detail: w.reviewToolsReadOnlyDetail, tone: "review" }
      : { icon: Users, title: w.reviewToolsAvailable, detail: w.reviewToolsAvailableDetail, tone: "available" };
  const groups = teamQ.data?.groups ?? [];
  const hasDevBinding = bindings.some((b) => b.lane === "dev_test");
  const hasProdBinding = bindings.some((b) => b.lane === "prod");

  const canDevLease =
    isOwner ||
    project.permissions.working_key_lease ||
    project.permissions.dev_ledger_and_test_data;
  const canLiveLease = isOwner || project.permissions.live_app_data;

  function submitBinding() {
    if (saveBinding.isPending) return;
    setSavedMsg("");
    if (!targetRef.trim()) {
      setPanelErr(w.bindRefEmptyError);
      return;
    }
    if (!upstreamSecret.trim()) {
      setPanelErr(w.bindSecretEmptyError);
      return;
    }
    const cols = splitCollections(allowedCollections);
    if (!cols.length) {
      setPanelErr(w.bindCollectionsEmptyError);
      return;
    }
    const actions: string[] = [];
    if (allowRead) actions.push("read");
    if (allowWrite) actions.push("write");
    if (allowEdit) actions.push("edit");
    if (allowDelete) actions.push("delete");
    if (!actions.length) {
      setPanelErr(w.bindScopeEmptyError);
      return;
    }
    setPanelErr("");
    saveBinding.mutate({ allowedActions: actions, cols });
  }

  return (
    <>
      <p>{w.keysIntro}</p>
      <ErrorBanner message={panelErr} onDismiss={() => setPanelErr("")} />
      {savedMsg && (
        <div className="acs-success-banner" role="status">
          <Check aria-hidden="true" />
          <span>{savedMsg}</span>
        </div>
      )}

      {canConfigureKeys && (
        <section className="acs-key-section">
          <h2>{w.bindKeyHeading}</h2>
          <details className="acs-guide-box">
            <summary>
              <KeyRound aria-hidden="true" />
              <span>{w.octoGuideSummary}</span>
            </summary>
            <ol className="acs-guide-steps">
              <li>{w.octoGuideStep1}</li>
              <li>{w.octoGuideStep2}</li>
              <li>{w.octoGuideStep3}</li>
            </ol>
            <a
              className="acs-guide-link"
              href={w.octoGuideUrl}
              target="_blank"
              rel="noreferrer"
            >
              <span>{w.octoGuideLinkLabel}</span>
              <ExternalLink aria-hidden="true" />
            </a>
          </details>
          <form
            className="acs-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              submitBinding();
            }}
          >
            <label htmlFor="bind-lane">{w.bindLaneLabel}</label>
            <select
              id="bind-lane"
              value={lane}
              onChange={(e) => setLane(e.target.value as "dev_test" | "prod")}
            >
              <option value="dev_test">{w.laneDevLabel}</option>
              {isOwner && <option value="prod">{w.laneProdLabel}</option>}
            </select>

            <label htmlFor="bind-ref">{w.bindRefLabel}</label>
            <input
              id="bind-ref"
              placeholder={w.bindRefPlaceholder}
              value={targetRef}
              onChange={(e) => setTargetRef(e.target.value)}
            />

            <label htmlFor="bind-url">{w.bindUrlLabel}</label>
            <input
              id="bind-url"
              type="url"
              autoComplete="off"
              placeholder={w.bindUrlPlaceholder}
              value={upstreamUrl}
              onChange={(e) => setUpstreamUrl(e.target.value)}
            />

            <label htmlFor="bind-secret">{w.bindSecretLabel}</label>
            <input
              id="bind-secret"
              aria-describedby="bind-secret-notice"
              type="password"
              autoComplete="off"
              placeholder={w.bindSecretPlaceholder}
              value={upstreamSecret}
              onChange={(e) => setUpstreamSecret(e.target.value)}
            />
            <small id="bind-secret-notice">{w.savedKeyNotice}</small>

            <label htmlFor="bind-collections">{w.bindCollectionsLabel}</label>
            <input
              id="bind-collections"
              placeholder={w.bindCollectionsPlaceholder}
              value={allowedCollections}
              onChange={(e) => setAllowedCollections(e.target.value)}
            />

            <small>{w.bindScopesLabel}</small>
            <div className="row acs-invite-toggles">
              <Toggle
                checkbox
                name={w.scopeRead}
                value={allowRead}
                change={setAllowRead}
              />
              <Toggle
                checkbox
                name={w.scopeWrite}
                value={allowWrite}
                change={setAllowWrite}
              />
              <Toggle
                checkbox
                name={w.scopeEdit}
                value={allowEdit}
                change={setAllowEdit}
              />
              <Toggle
                checkbox
                name={w.scopeDelete}
                value={allowDelete}
                change={setAllowDelete}
              />
            </div>

            <div className="row actions">
              <sakuga-button
                disabled={saveBinding.isPending}
                onClick={submitBinding}
              >
                <Plus /> {saveBinding.isPending ? w.savingBtn : w.saveBindingBtn}
              </sakuga-button>
            </div>
          </form>
        </section>
      )}

      {!bindings.length ? (
        <div className="acs-github-only-card" role="note">
          <strong>{w.noBindings}</strong>
          <p>{w.noBindingsHint}</p>
        </div>
      ) : (
        bindings.map((b) => (
          <div className="tool acs-binding-card" key={b.binding_id}>
            <small>
              {b.lane === "prod" ? w.laneProdLabel : w.laneDevLabel} · #
              {b.secret_fingerprint}
            </small>
            <h3>{b.target_ref}</h3>
            <div className="row acs-pills">
              <span className="acs-pill">
                {b.upstream_url
                  ? b.upstream_url.replace(/^https:\/\//i, "")
                  : w.hostedOctoBadge}
              </span>
              {(b.allowed_collections ?? ["*"]).map((col) => (
                <span className="acs-pill ok" key={col}>
                  {w.collectionsLabel}: {col}
                </span>
              ))}
              {b.allowed_actions.map((act) => (
                <span className="acs-pill" key={act}>
                  {act}
                </span>
              ))}
            </div>
          </div>
        ))
      )}

      <section className="acs-key-section">
        <h2>{w.mintHeading}</h2>
        {(canDevLease && hasDevBinding) || (canLiveLease && hasProdBinding) ? (
          <>
            <div className="acs-auto-lease-card">
              <p>{w.autoLeaseSummary}</p>
              {groups.length > 0 && (
                <div className="row acs-pills">
                  {groups.map((g) => (
                    <span className="acs-pill ok" key={g.group_id}>
                      {g.name} ·{" "}
                      {(g.lease_policy?.collections ?? ["*"]).join(", ")} ·{" "}
                      {(g.lease_policy?.actions ?? ["read"]).join("/")}
                    </span>
                  ))}
                </div>
              )}
              <div className="row actions">
                <Button type="button" variant="outline" onClick={onSwitchToTeam}>
                  {w.manageGroupsBtn}
                </Button>
              </div>
            </div>

            <details className="acs-guide-box">
              <summary>
                <KeyRound aria-hidden="true" />
                <span>{w.manualScriptDrawer}</span>
              </summary>
              <p className="acs-muted-note">{w.manualScriptHint}</p>
              <div className="row actions">
                {canDevLease && hasDevBinding && (
                  <sakuga-button
                    disabled={mintAuto.isPending}
                    onClick={() => mintAuto.mutate("dev_test")}
                  >
                    {mintAuto.isPending
                      ? w.generatingTokenBtn
                      : w.generateMyTokenBtn}
                  </sakuga-button>
                )}
                {canLiveLease && hasProdBinding && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={mintAuto.isPending}
                    onClick={() => mintAuto.mutate("prod")}
                  >
                    {w.createLiveLease}
                  </Button>
                )}
              </div>
            </details>
          </>
        ) : (
          <p>{!bindings.length ? w.noBindingsHint : w.noRole}</p>
        )}

        {issued && (
          <div className="review acs-lease-card">
            <small>{w.leaseNote}</small>
            <time dateTime={new Date(issued.expires_at * 1000).toISOString()}>
              {w.leaseExpires} {new Date(issued.expires_at * 1000).toLocaleString()}
            </time>
            <div className="row acs-pills">
              {(issued.collections ?? ["*"]).map((c) => (
                <span className="acs-pill ok" key={c}>
                  {c}
                </span>
              ))}
              {issued.scopes.map((s) => (
                <span className="acs-pill" key={s}>
                  {s}
                </span>
              ))}
            </div>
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
      </section>

      <section className="acs-key-section">
        <h2>{w.serverAddressHeading}</h2>
        <p>{w.serverAddressHint}</p>
        <Endpoint />

        <div className="acs-mcp-connect-box">
          <div role="status" className="acs-review-status" data-tone={reviewTools.tone}>
            <reviewTools.icon aria-hidden="true" />
            <div>
              <strong>{reviewTools.title}</strong>
              <p>{reviewTools.detail}</p>
            </div>
          </div>
          <div className="row actions">
            <Button
              type="button"
              variant="outline"
              disabled={issueMcpToken.isPending}
              onClick={() => issueMcpToken.mutate()}
            >
              {issueMcpToken.isPending ? w.mcpConnectingBtn : w.mcpConnectBtn}
            </Button>
          </div>
          {mcpConfig &&
            (() => {
              const jsonSnippet = JSON.stringify(
                {
                  mcpServers: {
                    acs: {
                      command: "acs-mcp-bridge",
                      args: [],
                    },
                  },
                },
                null,
                2,
              );
              const codexSnippet = [
                "[mcp_servers.acs]",
                'command = "acs-mcp-bridge"',
                "args = []",
              ].join("\n");
              return (
                <div className="acs-mcp-snippets">
                  <p className="acs-muted-note">{w.mcpConnectHint}</p>
                  {mcpConfig.github_context_expires_at !== undefined && (
                    <p className="acs-muted-note">
                      {mcpConfig.github_context_expires_at
                        ? `${w.githubReadUntil} ${new Date(mcpConfig.github_context_expires_at * 1000).toLocaleString()}`
                        : w.githubReadMissing}
                    </p>
                  )}
                  <div>
                    <small>{w.mcpTokenLabel}</small>
                    <div className="endpoint">
                      <code>{w.privateSignIn}</code>
                      <button
                        type="button"
                        aria-label={w.copySignIn}
                        onClick={async () => {
                          await navigator.clipboard?.writeText(mcpConfig.token);
                          setCopiedSnippet("token");
                        }}
                      >
                        {copiedSnippet === "token" ? <Check /> : <Copy />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <small>{w.mcpAntigravityLabel}</small>
                    <div className="acs-code-card">
                      <pre>{jsonSnippet}</pre>
                      <button
                        type="button"
                        className="acs-mini-btn"
                        onClick={async () => {
                          await navigator.clipboard?.writeText(jsonSnippet);
                          setCopiedSnippet("json");
                        }}
                      >
                        {copiedSnippet === "json" ? (
                          <Check />
                        ) : (
                          <Copy />
                        )}
                        {copiedSnippet === "json" ? w.copiedText : w.copyText}
                      </button>
                    </div>
                  </div>
                  <div>
                    <small>{w.mcpCodexLabel}</small>
                    <div className="acs-code-card">
                      <pre>{codexSnippet}</pre>
                      <button
                        type="button"
                        className="acs-mini-btn"
                        onClick={async () => {
                          await navigator.clipboard?.writeText(codexSnippet);
                          setCopiedSnippet("codex");
                        }}
                      >
                        {copiedSnippet === "codex" ? (
                          <Check />
                        ) : (
                          <Copy />
                        )}
                        {copiedSnippet === "codex" ? w.copiedText : w.copyText}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
        </div>
      </section>
    </>
  );
}
