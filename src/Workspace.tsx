import { useState, useRef, useEffect } from "react";
import {
  GitPullRequest,
  BookOpen,
  Users,
  Cable,
  Github,
  LogOut,
  Check,
  LockKeyhole,
  Plus,
  ArrowDown,
} from "lucide-react";
import { Brand, Endpoint, Review } from "./App";
import copy from "../content/acs.json";
import { projects } from "../content/projects";

function Toggle({
  name,
  value,
  change,
  checkbox = false,
}: {
  name: string;
  value: boolean;
  change: (v: boolean) => void;
  checkbox?: boolean;
}) {
  const element = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = element.current as HTMLElement & { checked: boolean };
    const update = () => change(el.checked);
    el.addEventListener("change", update);
    return () => el.removeEventListener("change", update);
  }, [change]);
  return checkbox ? (
    <sakuga-checkbox ref={element} checked={value}>
      {name}
    </sakuga-checkbox>
  ) : (
    <sakuga-toggle ref={element} label={name} checked={value} />
  );
}
const tabs = [
  ["Review", GitPullRequest],
  ["Decisions", BookOpen],
  ["Teammates", Users],
  ["Tools", Cable],
] as const;
function projectState(project: (typeof projects)[number]) {
  return {
    reviewed: false,
    approved: false,
    published: false,
    saved: false,
    people: project.members.map((name, i) => ({
      name,
      ledger: i !== 1,
      publisher: i === 0,
    })),
  };
}
export default function Workspace() {
  const [records, setRecords] = useState(() => projects.map(projectState));
  const [index, select] = useState(0);
  const [tab, open] = useState(0);
  const project = projects[index],
    data = records[index];
  function change(patch: Partial<typeof data>) {
    setRecords((all) =>
      all.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  }
  const roles = [
    project.owner ? "Owner" : "Collaborator",
    "ACS + Studio Kit",
    project.ledger && "Octo",
    project.publisher && "Publisher",
  ].filter(Boolean);
  return (
    <main className="desk">
      <header>
        <Brand />
        <div className="group">
          <strong>Demo workspace</strong>
          <a href="/workspace">
            <LogOut /> Exit
          </a>
        </div>
      </header>
      <div className="layout">
        <aside>
          <label>
            <Github /> Project
          </label>
          <select
            aria-label="Project"
            value={index}
            onChange={(e) => {
              select(Number(e.target.value));
              open(0);
            }}
          >
            {projects.map((p, i) => (
              <option key={p.repo} value={i}>
                {p.team} / {p.repo}
              </option>
            ))}
          </select>
          <nav>
            {tabs.map(([name, Icon], i) => (
              <button
                aria-current={tab === i ? "page" : undefined}
                key={name}
                onClick={() => open(i)}
              >
                <Icon />
                {name}
              </button>
            ))}
          </nav>
          <section>
            <strong>Ari · {roles[0]}</strong>
            <p>{roles.slice(1).join(" · ")}</p>
          </section>
        </aside>
        <article key={index + "-" + tab}>
          <small>
            {project.team} / {project.repo}
          </small>
          {tab === 0 && (
            <>
              <h1>{project.task}</h1>
              <Review {...project} />
              <div className="row actions">
                <Toggle
                  checkbox
                  name="Reviewed changes"
                  value={data.reviewed}
                  change={(reviewed) =>
                    change({
                      reviewed,
                      approved: reviewed && data.approved,
                      published: reviewed && data.published,
                    })
                  }
                />
                {!data.approved ? (
                  <sakuga-button
                    disabled={!data.reviewed}
                    onClick={() => data.reviewed && change({ approved: true })}
                  >
                    Approve
                  </sakuga-button>
                ) : project.publisher && !data.published ? (
                  <sakuga-button onClick={() => change({ published: true })}>
                    Publish demo
                  </sakuga-button>
                ) : (
                  <strong>
                    <Check /> Approved
                  </strong>
                )}
              </div>
              <p role="status">
                {data.published
                  ? copy.published
                  : data.approved
                    ? copy.approved
                    : copy.pending}
              </p>
              <button onClick={() => open(1)}>
                <BookOpen /> View decisions
              </button>
            </>
          )}
          {tab === 1 && (
            <>
              <h1>Decisions</h1>
              {!project.ledger ? (
                <p>
                  <LockKeyhole /> {copy.noAccess}
                </p>
              ) : (
                <>
                  <h2>Chat summary</h2>
                  <p>{project.summary}</p>
                  {!data.saved ? (
                    <sakuga-button onClick={() => change({ saved: true })}>
                      Save decision
                    </sakuga-button>
                  ) : (
                    <strong>
                      <Check /> Saved to Octo
                    </strong>
                  )}
                  <hr />
                  <h2>Project history</h2>
                  <p>{copy.capture}</p>
                  {data.saved && (
                    <>
                      <strong>{project.summary}</strong>
                      <p>
                        <ArrowDown /> Replaces
                      </p>
                    </>
                  )}
                  <div className="muted">{project.prior}</div>
                  <p>
                    <GitPullRequest /> Merged PR #18 · <Github /> Issue #12
                  </p>
                </>
              )}
            </>
          )}
          {tab === 2 && (
            <>
              <h1>Teammates</h1>
              <p>{project.owner ? copy.permissions : copy.limited}</p>
              <div className="person">
                <strong>
                  {project.owner ? "Ari" : project.members[0]} · Owner
                </strong>
                <small>Octo</small>
                <small>Publisher</small>
              </div>
              {data.people.map((person, i) => (
                <div className="person" key={person.name}>
                  <span>
                    {!project.owner && i === 0 ? "Ari" : person.name}
                    <small>ACS + Studio Kit</small>
                  </span>
                  {(["ledger", "publisher"] as const).map((key) =>
                    project.owner ? (
                      <Toggle
                        key={key}
                        name={person.name + " " + key}
                        value={person[key]}
                        change={(v) =>
                          change({
                            people: data.people.map((p) =>
                              p === person ? { ...p, [key]: v } : p,
                            ),
                          })
                        }
                      />
                    ) : (
                      <span key={key}>
                        {(i === 0 ? project[key] : person[key]) ? "Yes" : "No"}
                      </span>
                    ),
                  )}
                </div>
              ))}
              {project.owner && (
                <>
                  <p>{copy.demoInvite}</p>
                  {data.people.length === project.members.length ? (
                    <sakuga-button
                      onClick={() =>
                        change({
                          people: [
                            ...data.people,
                            {
                              name: project.guest,
                              ledger: false,
                              publisher: false,
                            },
                          ],
                        })
                      }
                    >
                      <Plus /> Add {project.guest}
                    </sakuga-button>
                  ) : (
                    <button
                      onClick={() =>
                        change({ people: data.people.slice(0, -1) })
                      }
                    >
                      Remove {project.guest}
                    </button>
                  )}
                </>
              )}
              <p>
                <LockKeyhole /> {copy.server}
              </p>
            </>
          )}
          {tab === 3 && (
            <>
              <h1>Connected tools</h1>
              <p>{copy.tools}</p>
              {["Codex", "Antigravity", "Claude Code", "Cursor"].map((name) => (
                <div className="row tool" key={name}>
                  <b>{name}</b>
                  <span>
                    <Check /> ACS + Studio Kit
                  </span>
                </div>
              ))}
              <p>{copy.coordinator}</p>
              <Endpoint />
            </>
          )}
          <p className="muted">{copy.demo}</p>
        </article>
      </div>
    </main>
  );
}
