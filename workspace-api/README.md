# ACS workspace API

Run `cargo run --locked` here and `pnpm dev` at the repository root. Vite proxies `/api/workspace/` to 127.0.0.1 on port 4190. `cargo test --locked` uses local fixtures and in-memory SQLite. Without configuration the public homepage and preview work and the workspace shows a setup message.

## GitHub App

Register a GitHub App with user authorization, a callback of `https://acs.design-bakery.com/api/workspace/callback`, and read access to repository metadata and pull requests. Install it on participating repositories. For development use a matching callback under the local HTTPS origin and set `ACS_ORIGIN` to that origin without a trailing slash.

Supply the following runtime variables through the deployment environment. Keep them out of Vite, shell history and version control.

- `ACS_CLIENT_ID` and `ACS_CLIENT_SECRET` are the GitHub App client credentials.
- `ACS_PROJECTS` is a JSON object keyed by numeric GitHub repository ID. Each entry identifies the owning account ID and the authorized workspace owner’s GitHub user ID. Only connected repositories appear. For example, `{"123":{"account":45,"owner":67}}`.
- An optional `octo` object on the entry contains `url` (Octo base URL), `project` (workspace UUID) and `key` (workspace read credential). The Decisions tab returns up to 50 statements.
- An optional `panel` object contains `url` (private Command Center panel base URL), `project` (project UUID) and `key` (gateway bearer credential). Use a protected internal gateway that can reach the loopback-only panel. Keep the panel private. The server filters drafts by project and rechecks draft version and publisher access before a confirmed publish. The panel lacks an atomic conditional update, so a concurrent edit after the final check is still possible.

Use HTTPS for services outside the local host. URLs must omit the trailing slash. The API never accepts service URLs from the browser.

## Runtime

Caddy forwards the workspace prefix to a single private Compose service. SQLite grants persist in the workspace-state volume. Sessions are opaque, expire within eight hours, and end when the process restarts. Sign-out removes the local session. Membership is checked on every protected request. Grants are independent of membership and survive a collaborator leaving and later rejoining. Changing the configured account or owner isolates old grants.

The existing MCP service still authenticates separately. This change does not forward browser credentials to AI tools. The web rollback script switches the web image only. The API service is built separately.
