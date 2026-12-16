# ACS — Agent Coordination System

ACS brings the changes a team makes across coding tools into one human review.

| Route | What you can try |
| --- | --- |
| `/` | Strike a peak with a pointer, touch or keys 1–3. The next strike restores the previous peak. How ACS works opens an example review and the coordinator address. |
| `/brand.html` | Try the original switch, checkbox and button animations on the motion board. |
| `/workspace` | Sign in with GitHub and open the assigned project workspace. |
| `/workspace/preview` | Switch between three sample projects in two teams, review a change, save a summary, and adjust teammate roles as the owner. |

The signed-in workspace uses TanStack Query for repository data, XState 5 for the session lifecycle and shadcn tabs, buttons and alerts. The Rust [Axum API](workspace-api/README.md) handles GitHub App sign-in, repository membership, SQLite permissions and optional project integrations. The demo route is separate and keeps its sample data in memory.

## Interaction

The camera starts only after consent. Show one palm on each side of the desktop view, or one on a phone.
Sweep down, across, diagonally or in a circle and close a fist. A short movement chooses a random power.
The worker processes frames locally. Stop camera or hide the page to end the stream.
The Sound switch controls the generated music and effects. Pause freezes the scene.
Reduced motion skips the animated strikes.

## Source and credits

- `src/App.tsx`, `src/Workspace.tsx` and `src/comic.css` render the public site and preview. Copy and sample projects live in `content/acs.json` and `content/projects.ts`.
- `src/game/` contains the landscape, gesture controls and synthesized score. `public/vision.worker.js` uses the [MediaPipe gesture recognizer](https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task) with local model and WASM assets.
- The three controls and their drawing engine in `public/sakuga/` come from [Justin Finkelman's Sakuga VFX](https://github.com/finktheartist/sakuga-vfx/tree/7528b254aad27dbb60273ad37961457139da6680). [MIT license](public/sakuga/LICENSE.txt).
- [Visual review](docs/review/) includes desktop and mobile captures. The retired constellation content remains available to its original build checks. Those checks do not test the new interactions.

## Local development

Node 24 and pnpm 10.32.1 — the versions CI and the container image use.

```bash
pnpm install --frozen-lockfile
pnpm dev          # http://localhost:8080
```

```bash
pnpm lint
pnpm typecheck
pnpm build
```

## Deployment

The site runs on the Mac as the Docker container **`acs-web`** — Caddy serving the Vite
build, attached to the external `study-os_edge` network. The container name and that
network attachment are load-bearing: the Cloudflare tunnel reaches the site by container
name, so both compose files are always passed together.

Deploys are **pull-based**. The Mac is not publicly reachable, so there is no webhook:
the launchd agent `com.acs.autodeploy` polls `origin/main` every 300 seconds and runs
`deploy/gravebuster/autodeploy.sh`, which delegates to `deploy.sh`. That script fetches
the ref, builds a tagged image, swaps the container, smoke-tests it, and rolls back to
the previous image on failure. A commit that failed its smoke test is recorded as
`FAILED_SHA` and is not retried until a new commit lands.

Manual deploy, from the checkout on the Mac:

```bash
cd ~/apps/acs-constellation

deploy/gravebuster/deploy.sh                  # deploy origin/main
deploy/gravebuster/deploy.sh --ref <sha>      # deploy a specific commit
deploy/gravebuster/deploy.sh --no-pull        # deploy the local checkout as-is
deploy/gravebuster/deploy.sh --list           # list local acs-web image tags
deploy/gravebuster/rollback.sh                # return to the previous image
```

Build the image directly:

```bash
docker build -f deploy/gravebuster/Dockerfile -t acs-web:local .
```

### Tunnel routing

Two machines each run a cloudflared tunnel that can answer for this hostname, and each
has its own container named `acs-web`. **Which build is live is decided by the DNS
CNAME**, not by which deploy is current — a stale site can return 200 indefinitely.

Before blaming a deploy, compare the asset hash in the live HTML against the container's
own:

```bash
curl -sS https://acs.design-bakery.com/ | grep -oE 'index-[A-Za-z0-9_-]+\.js'
ssh mac-ts 'curl -sS http://127.0.0.1:8097/ | grep -oE "index-[A-Za-z0-9_-]+\.js"'
```

If they differ, DNS is pointing at the wrong tunnel. The live site resolves to the
`octo-mac` tunnel, whose ingress carries `acs.design-bakery.com → http://acs-web:80`.
