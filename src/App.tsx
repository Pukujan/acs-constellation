import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  Github,
  X,
  LockKeyhole,
  Check,
  Copy,
  Hand,
  Sparkles,
  BookOpen,
  RotateCcw,
  Pause,
  Play,
  ArrowRight,
  Move3d,
} from "lucide-react";
import copy from "../content/acs.json";
const Workspace = lazy(() => import("./Workspace"));
export function Brand() {
  return (
    <a href="/" className="brand" aria-label="ACS home">
      <img src="/spark.svg" alt="" />
      <strong>ACS</strong>
      <small>{copy.title}</small>
    </a>
  );
}
export function Endpoint() {
  const url = "https://acs.design-bakery.com/mcp";
  const [saved, set] = useState(false);
  return (
    <div className="endpoint">
      <code>{url}</code>
      <button
        aria-label="Copy MCP address"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            set(true);
            setTimeout(() => set(false), 1800);
          } catch {
            window.prompt("MCP URL", url);
          }
        }}
      >
        {saved ? <Check /> : <Copy />}
      </button>
    </div>
  );
}
export function Review({
  before = "Pay",
  after = "Pay $46",
  members = ["Mia", "Jo", "Sam"],
} = {}) {
  return (
    <div className="review">
      <div className="apps">
        {["Ari", ...members]
          .map(
            (name, i) =>
              name +
              " · " +
              ["Codex", "Antigravity", "Claude Code", "Cursor"][i],
          )
          .map((a) => (
            <span key={a}>{a}</span>
          ))}
      </div>
      <div className="diff">
        <span>
          Before<strong>{before}</strong>
        </span>
        <ArrowRight />
        <span>
          After<strong>{after}</strong>
        </span>
      </div>
      <div className="row">
        <span>
          <Check /> Checks passed
        </span>
        <span>
          <LockKeyhole /> main protected
        </span>
      </div>
    </div>
  );
}
function Home() {
  const guide = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    void import("./game/scene.js");
  }, []);
  return (
    <main className="home">
      <canvas aria-label="Three mountain peaks" />
      <header>
        <Brand />
        <sakuga-button
          onClick={() => setTimeout(() => location.assign("/workspace"), 800)}
        >
          <Github /> {copy.login}
        </sakuga-button>
      </header>
      <section className="headline">
        <h1>
          {copy.headline[0]} <em>{copy.headline[1]}</em>
        </h1>
        <span id="hint">{copy.hint}</span>
      </section>
      <span id="announce" className="sr" aria-live="polite" />
      <footer>
        <div className="group">
          <button id="info" onClick={() => guide.current?.showModal()}>
            <BookOpen />
            How ACS works
          </button>
          <span id="count">0 / 3 peaks</span>
        </div>
        <div className="group controls">
          <label>
            Sound <sakuga-toggle id="sound" checked label="Sound" />
          </label>
          <button id="cam">
            <Hand />
            <span>Hand control</span>
          </button>
          <button id="gyro">
            <Move3d />
            <span>Tilt</span>
          </button>
          <button id="pause">
            <Pause />
            <Play />
            <span>Pause</span>
          </button>
          <button id="reset">
            <RotateCcw />
            Restore
          </button>
        </div>
      </footer>
      <aside hidden id="statusMsg" role="status" />
      <dialog id="consent">
        <form method="dialog">
          <h2>{copy.hands}</h2>
          <p>{copy.camera}</p>
          <div className="row">
            <button>Cancel</button>
            <button id="allow" type="button" className="cta">
              Enable camera
            </button>
          </div>
        </form>
      </dialog>
      <dialog id="guide" ref={guide}>
        <form method="dialog">
          <button className="close" aria-label="Close">
            <X />
          </button>
        </form>
        <h2>{copy.title}</h2>
        <p>{copy.intro}</p>
        <Review />
        <p>{copy.invite}</p>
        <p>{copy.capture}</p>
        <details>
          <summary>How to play</summary>
          <p>{copy.play}</p>
        </details>
        <p>{copy.coordinator}</p>
        <Endpoint />
        <a className="cta" href="/workspace">
          Explore workspace <ArrowRight />
        </a>
      </dialog>
    </main>
  );
}
function Entry() {
  return (
    <main className="entry">
      <header>
        <Brand />
      </header>
      <article className="panel">
        <img src="/spark.svg" alt="" />
        <h1>Meet your workspace!</h1>
        <p>{copy.preview}</p>
        <sakuga-button
          onClick={() =>
            setTimeout(() => location.assign("/workspace/preview"), 800)
          }
        >
          <Sparkles /> Explore demo
        </sakuga-button>
        <a href="/">{copy.back}</a>
      </article>
    </main>
  );
}
export default function App() {
  const route = location.pathname.replace(/\/+$/, "");
  if (route === "/workspace") return <Entry />;
  if (route === "/workspace/preview")
    return (
      <Suspense fallback={<Brand />}>
        <Workspace />
      </Suspense>
    );
  return <Home />;
}
