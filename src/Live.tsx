import { useState, useEffect } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useMutation,
} from "@tanstack/react-query";
import { assign, fromPromise, setup } from "xstate";
import { useMachine } from "@xstate/react";
import {
  Github,
  LogOut,
  Users,
  BookOpen,
  GitPullRequest,
  Cable,
  Send,
} from "lucide-react";
import { Tabs, TabsList, TabsContent, TabsTrigger } from "./components/ui/tabs";
import { Button } from "./components/ui/button";
import { Alert, AlertDescription } from "./components/ui/alert";
import { Toggle } from "./Toggle";
import { Brand, Endpoint } from "./App";
import { words as w } from "../content/live";
import copy from "../content/acs.json";
type Roles = { owner: boolean; ledger: boolean; publisher: boolean };
type Project = Roles & {
  id: number;
  name: string;
  hasOcto: boolean;
  hasPanel: boolean;
};
type Person = Roles & { id: number; login: string };
type User = { id: number; login: string; projects: Project[] };
type Session = User | { ready: boolean };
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
  const response = await fetch("/api/workspace/" + path, {
    signal,
    method,
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (response.status === 401 || response.status === 403)
    window.dispatchEvent(new Event("acs-expired"));
  if (!response.ok) throw Error(String(response.status));
  return response.json();
}
const machine = setup({
  types: {} as {
    context: { user: User | null };
    events:
      | { type: "RETRY" }
      | { type: "LOGIN" }
      | { type: "LOGOUT" }
      | { type: "RESET" };
  },
  actors: {
    session: fromPromise<Session>(({ signal }) =>
      api<Session>("me", "GET", undefined, signal),
    ),
    logout: fromPromise(() => api("logout", "POST")),
  },
}).createMachine({
  initial: "checking",
  context: { user: null },
  states: {
    checking: {
      entry: [() => client.clear(), assign({ user: null })],
      invoke: {
        src: "session",
        onDone: [
          {
            guard: ({ event }) => "login" in event.output,
            target: "inside",
            actions: assign({ user: ({ event }) => event.output as User }),
          },
          {
            guard: ({ event }) => "ready" in event.output && event.output.ready,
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
      entry: [() => client.clear(), assign({ user: null })],
      invoke: { src: "logout", onDone: "checking", onError: "error" },
    },
    error: { on: { RETRY: "checking" } },
  },
});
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
  if (state.matches("inside") && state.context.user)
    return (
      <QueryClientProvider client={client}>
        <Desk user={state.context.user} exit={() => send({ type: "LOGOUT" })} />
      </QueryClientProvider>
    );
  const login = state.matches("outside"),
    retry = state.matches("setup") || state.matches("error");
  return (
    <main className="entry">
      <header>
        <Brand />
      </header>
      <article className="panel">
        <img src="/spark.svg" alt="" />
        <h1>Meet your workspace!</h1>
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
          <Button onClick={() => send({ type: "RETRY" })}>Try again</Button>
        )}
        <a href="/workspace/preview">Explore demo</a>
        <a href="/">{copy.back}</a>
      </article>
    </main>
  );
}
const sections = [
  ["pulls", "Review", GitPullRequest],
  ["ledger", "Decisions", BookOpen],
  ["members", "Teammates", Users],
  ["drafts", "Publishing", Send],
  ["tools", "Tools", Cable],
] as const;
function Desk({ user, exit }: { user: User; exit: () => void }) {
  const [id, select] = useState(user.projects[0]?.id);
  const p = user.projects.find((x) => x.id === id);
  return (
    <main className="desk live">
      <header>
        <Brand />
        <div className="group">
          <strong>{user.login}</strong>
          <Button onClick={exit}>
            <LogOut />
            Sign out
          </Button>
        </div>
      </header>
      {!p ? (
        <article className="panel">
          <p>{w.empty}</p>
        </article>
      ) : (
        <Tabs key={id} defaultValue="pulls" className="layout">
          <aside>
            <label htmlFor="repo">
              <Github />
              Project
            </label>
            <select
              id="repo"
              value={id}
              onChange={(e) => select(Number(e.target.value))}
            >
              {user.projects.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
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
              <strong>{p.owner ? "Owner" : "Collaborator"}</strong>
              <p>
                ACS + Studio Kit {p.ledger && " · Octo"}{" "}
                {p.publisher && " · Publisher"}
              </p>
            </section>
          </aside>
          <article>
            <small>{p.name}</small>
            {sections.map(([key, name]) => (
              <TabsContent value={key} key={key}>
                <h1>{name}</h1>
                {key === "tools" ? (
                  <>
                    <p>{w.tools}</p>
                    <Endpoint />
                  </>
                ) : (key === "members" && !p.owner) ||
                  (key === "ledger" && !p.ledger) ||
                  (key === "drafts" && !p.publisher) ? (
                  <p>{w.noRole}</p>
                ) : (key === "ledger" && !p.hasOcto) ||
                  (key === "drafts" && !p.hasPanel) ? (
                  <p>{w.missing}</p>
                ) : (
                  <Rows project={p} section={key} user={user.id} />
                )}
              </TabsContent>
            ))}
          </article>
        </Tabs>
      )}
    </main>
  );
}
type Row = Person & {
  title: string;
  number: number;
  author: string;
  draft: boolean;
  statement: string;
  date: string;
  body: string;
  version: string;
};
function Rows({
  project: p,
  section,
  user,
}: {
  project: Project;
  section: string;
  user: number;
}) {
  const path = p.id + "/" + section,
    queryKey = [user, p.id, section];
  const q = useQuery({
    queryKey,
    queryFn: ({ signal }) => api<Row[]>(path, "GET", undefined, signal),
    refetchInterval: 60000,
  });
  const write = useMutation({
    mutationFn: ({
      row,
      role,
      enabled,
    }: {
      row: Row;
      role?: string;
      enabled?: boolean;
    }) =>
      role
        ? api(path + "/" + row.id, "PUT", { role, enabled })
        : api(path + "/" + row.id, "POST", { version: row.version }),
    onSettled: () => client.invalidateQueries({ queryKey }),
  });
  if (q.isPending) return <p role="status">Loading…</p>;
  if (q.isError)
    return (
      <Alert>
        <AlertDescription>{w.error}</AlertDescription>
        <Button onClick={() => q.refetch()}>Retry</Button>
      </Alert>
    );
  return (
    <>
      {write.isError && <Alert>{w.unsaved}</Alert>}
      {section === "members" && (
        <>
          <p>{w.managed}</p>
          <div className="person">
            <strong>GitHub</strong>
            <small>Octo</small>
            <small>Publisher</small>
          </div>
        </>
      )}
      {!q.data.length && (
        <p>
          {section === "pulls"
            ? w.noPulls
            : section === "ledger"
              ? w.noClaims
              : w.noDrafts}
        </p>
      )}
      {q.data.map((row) =>
        section === "members" ? (
          <div className="person" key={row.id}>
            <strong>
              {row.login}
              {row.owner && <small>Owner</small>}
            </strong>
            {(["ledger", "publisher"] as const).map((role) => (
              <Toggle
                key={role + row.id + q.dataUpdatedAt + String(write.isError)}
                name={row.login + " " + role}
                value={row[role]}
                disabled={row.owner || write.isPending}
                change={(enabled) => write.mutate({ row, role, enabled })}
              />
            ))}
          </div>
        ) : section === "pulls" ? (
          <div className="tool" key={row.number}>
            <small>
              #{row.number} · {row.author} {row.draft && " · Draft"}
            </small>
            <h3>{row.title}</h3>
            <a
              className="cta"
              href={"https://github.com/" + p.name + "/pull/" + row.number}
            >
              <Github />
              {w.github}
            </a>
          </div>
        ) : section === "ledger" ? (
          <div className="tool" key={row.id}>
            <small>{new Date(row.date).toLocaleString()}</small>
            <p>{row.statement}</p>
          </div>
        ) : (
          <details className="tool" key={row.id}>
            <summary>{row.title}</summary>
            <p className="draft">{row.body}</p>
            <sakuga-button
              disabled={write.isPending}
              onClick={() => {
                if (window.confirm(w.publish)) write.mutate({ row });
              }}
            >
              Publish
            </sakuga-button>
          </details>
        ),
      )}
    </>
  );
}
