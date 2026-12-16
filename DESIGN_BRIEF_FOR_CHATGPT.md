# Design & Build Brief for ChatGPT — ACS Homepage (`acs.design-bakery.com`)

Welcome! Read this brief together with [`AGENTS.md`](AGENTS.md) and **Issue #1 / #3 / #4** before designing or editing anything in this repository.

---

## 1. Mission & Live Setup

This repository powers **`https://acs.design-bakery.com`** (both the public homepage and the upcoming `/workspace` hub) and already fronts **`https://acs.design-bakery.com/mcp`** (your hosted Agent Stack + Studio Kit endpoint).

- **Phase 1 Goal (#1):** Replace the retired constellation demo (`Constellation.tsx`, `/map`, `/prd` static bundle) with a genuine, high-craft public homepage for **ACS (Agent Coordination System)** featuring the **"Sign in with GitHub"** workspace entry door.
- **Child Design Issue (#3):** Propose the distinct ACS brand direction and produce standalone desktop + mobile visual mockups (including the homepage and `/workspace` entry vision) for owner approval **before** editing `src/`.
- **Child Build Issue (#4):** Replace the retired UI with the approved homepage design, pass all checks, and submit a visual pull request with before-and-after screenshots (`Closes #1`, `Closes #4`).
- **Phase 2 Workspace Goal (#7 — follow-up built after v1.0):** Turns `/workspace` into the logged-in **Sign in with GitHub** hub where collaborators automatically get all assigned projects and owner-controlled roles (`ACS + Studio Kit`, `Project Octo Data/Ledger`, `Publisher`) with zero manual token juggling. Your `v1.0` homepage design should include the clear **"Sign in with GitHub"** door linking to `/workspace` so the entry point feels cohesive.

Your AI harness connects automatically to **`https://acs.design-bakery.com/mcp`** through `.mcp.json` / `.cursor/mcp.json` / `.gemini/settings.json` (`scripts/stack_mcp_connect.py`). Call `stack_start_task` on `Pukujan/acs-constellation` at the start of every task so you automatically receive Studio Kit UX rules and live Octo context.

---

## 2. Locked Owner Decisions (Brand & Audience)

- **Product Name:** **ACS (Agent Coordination System)**
- **Public Surfaces:**
  - `https://acs.design-bakery.com` — Public marketing homepage (with the primary **"Sign in with GitHub"** workspace door)
  - `https://acs.design-bakery.com/workspace` — Upcoming logged-in role-based project hub (Phase 2, **Issue #7**)
  - `https://acs.design-bakery.com/mcp` — Live hosted coordinator for AI coding apps
- **Primary Visitor:** Founders and small teams collaborating across multiple AI coding apps (`Antigravity`, `Claude Code`, `Codex`, `Cursor`).
- **Visual Direction:** Create a **brand-new, distinct identity** for ACS.
  - Do **NOT** reuse Design Bakery's dark-chalk + electric-lime look.
  - Do **NOT** reuse Octo's warm paper + deep pine editorial look.
  - Do **NOT** reuse Owlswift's sticker-slabs / hard drop shadows.
  - Do **NOT** use generic purple/indigo AI SaaS templates, glowing glassmorphism, or emoji filler.

---

## 3. The Story the Homepage Must *Show* (Show, Don't Tell)

Instead of walls of feature paragraphs, visually show these four truths clearly from the first screen:

1. **Every AI tool, one shared goal:** Multiple humans + different AI harnesses (`Antigravity`, `Claude Code`, `Codex`, `Cursor`) all feeding into **one plain visual review card** and **one protected GitHub `main` gate** — nobody ships blindly.
2. **Sign in once with GitHub → unlock every assigned project & role:**
   - **Sign in with GitHub (`acs.design-bakery.com`):** One login discovers the projects a teammate belongs to on GitHub.
   - **Collaborator role (automatic on GitHub invite):** Unlocks **ACS workflows + Studio Kit design rules** automatically across all their AI apps.
   - **Project Octo Data & Ledger (owner toggle per project):** Unlocks that project's live data and decision ledger without collaborators ever copying raw keys.
   - **Publisher role (owner toggle per project):** Optionally grants live **Command Center publishing** for that specific project. *(Server Management stays strictly owner-only.)*
3. **Never lose decisions across 100-message chats:** Visual proof of **two-moment capture** — one-click end-of-chat decision summary + automatic capture of every GitHub issue and merged PR into Octo's "what replaced what" graph.
4. **Live working coordinator (`acs.design-bakery.com/mcp`):** Cleanly show the live entry address and make connecting/testing frictionless.

---

## 4. Studio Kit Design Rules (Mandatory Discipline)

- **Design from zero copy:** Put the real visual UI or primary action first; cut eyebrow tags above headlines (`"WELCOME TO..."`, small-caps labels), filler sentences, and meta clutter.
- **One primary action per view:** Only one main CTA button per viewport, always visually clear and unambiguous.
- **Visual proof over text cards:** Render actual interactive/visual components or crisp bespoke diagrams rather than three generic text-only feature boxes.
- **No generic AI tropes:** Zero emojis, zero purple gradients, crisp contrast (at least 4.5:1 text contrast on surfaces).
- **Phone + Desktop parity:** Verify 390px phone width (16px gutters, no horizontal overflow) alongside desktop layout, and attach screenshots to your pull request.

---

## 5. Technical & Infrastructure Guardrails (Do Not Break)

1. **NEVER modify `/mcp` or `/mcp/health` routing in `deploy/gravebuster/Caddyfile`:** That reverse proxy serves `https://acs.design-bakery.com/mcp` to `http://agent-stack-mcp:8765` on `study-os_edge`. Keep `handle /mcp` and `handle /mcp/health` intact.
2. **Keep container & edge setup intact:** Do not rename `acs-web`, remove `study-os_edge`, or break `GET /healthz`.
3. **Respect existing CI gates (`.github/workflows/ci.yml`):** `pnpm lint`, `pnpm typecheck`, and `pnpm build` (including its content/copy checks if kept, or cleanly update the build script if replacing `content/` cleanly) must all pass.
4. **Follow ACS & OIO rules strictly:** Work on a feature branch tied to Issue `#3` or `#4` (never push directly to `main`), keep `CLAUDE.md` / `.claude/hooks/` untouched, and submit a visual PR card naming `Refs #3` / `Closes #1, Closes #4` with before-and-after screenshots.
