# DBX Secret Console

An open-source web interface for viewing, creating, updating, and deleting **Databricks Secret Scopes**, **Secrets**, and **Scope ACLs** using Databricks' native Secrets REST API (`v2.0`).

- **Hosting Stack:** Cloudflare Pages (Static UI + `/api/*` Pages Function proxy) + Cloudflare Workers (BFF API) + Cloudflare D1 (Encrypted credential metadata)
- **Zero-Storage Guarantee:** Databricks secret values, secret keys, scope names, and account metadata are never persisted in D1, browser storage, or logs.

---

## Key Features

- **Multi-workspace switching:** Register one Service Principal across multiple AWS, Azure, or GCP Databricks workspace hosts and switch seamlessly from the top-bar dropdown.
- **On-demand secret reveal:** Secret keys are listed via `/api/2.0/secrets/list`; values remain masked by default, fetched live per key via `/api/2.0/secrets/get`, and held only in transient UI memory while displayed.
- **Full Databricks-backed CRUD & ACLs:** Create/delete secret scopes, create/update/delete secrets (`string_value` UTF-8 or `bytes_value` Base64 up to 128 KB), and manage `READ`/`WRITE`/`MANAGE` scope ACLs.
- **Azure Key Vault scope guard:** Externally backed scopes display scope/Key Vault metadata and a read-only banner preventing unsupported Databricks secret mutations.
- **Strict security posture:** CSP-locked zero-dependency ES module frontend, write-only `AES-256-GCM` credential encryption, strict HTTPS SSRF validation, `__Host-` session cookies, and CSRF protections.

---

## Infrastructure & Hosting Architecture

The application runs entirely on Cloudflare's serverless edge using a strict separation between the static frontend, the Backend-for-Frontend (BFF) API Worker, encrypted credential storage in D1, and upstream Databricks APIs:

```mermaid
flowchart LR
    Browser["User Browser (Cloudflare Pages UI)"] -->|"HTTPS + __Host-dbx_session Cookie + CSRF Header"| PagesFn["Cloudflare Pages Function (/api/* Service Binding Proxy)"]
    PagesFn -->|"env.API_WORKER.fetch()"| Worker["Cloudflare Worker BFF (Auth, Crypto, SSRF Guard, Proxy)"]
    Worker -->|"Users, Workspaces & Ciphertext"| D1[("Cloudflare D1 SQLite")]
    Worker -->|"Worker Secrets: ENCRYPTION_KEY & SESSION_SIGNING_KEY"| Secrets["Cloudflare Worker Secrets"]
    Worker -->|"POST /oidc/v1/token (M2M OAuth)"| DbxOidc["Databricks Workspace OIDC"]
    Worker -->|"HTTPS GET/POST Secrets & SCIM /Me"| DbxApi["Databricks Workspace REST API v2.0"]
```

### How It Is Hosted

1. **Frontend (`apps/web/public` → Cloudflare Pages):**
   - Pure static HTML, CSS, and vanilla ES modules (zero third-party runtime dependencies or bundlers).
   - Security headers are enforced at the edge via `apps/web/public/_headers` (strict `Content-Security-Policy` with `default-src 'self'` and `connect-src 'self'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, and `HSTS`), plus `Cache-Control: no-store` on `/api/*`.
2. **Same-Origin API Proxy (`apps/web/functions/api/[[path]].js`):**
   - Intercepts all `/api/*` requests on the Pages origin and forwards them directly to the Worker BFF via Cloudflare Service Binding (`env.API_WORKER.fetch(request)`).
   - Keeping the UI and `/api/*` on the same HTTPS origin enables `__Host-dbx_session` (`HttpOnly; Secure; SameSite=Strict`) cookies without exposing cross-origin API tokens to JavaScript.
3. **Backend-for-Frontend Worker (`apps/worker` → Cloudflare Workers):**
   - Handles session authentication, CSRF/Origin validation, SSRF validation, credential encryption/decryption, M2M OAuth token exchange, and Databricks REST API proxying with `observability` logging disabled.
   - Outbound Databricks requests enforce `redirect: "error"` and a 15-second `AbortSignal.timeout`.
4. **Encrypted Metadata Store (`apps/worker/migrations` → Cloudflare D1):**
   - Stores only user UUIDs, Service Principal `client_id`, `AES-256-GCM`-encrypted `client_secret` ciphertext, and validated workspace host URLs.
5. **CI/CD & Secret Hygiene (`.github/workflows/`):**
   - `wrangler.toml` files are intentionally git-ignored (`**/wrangler.toml`) so no Cloudflare project names, Worker service names, D1 database IDs, or allowed origins are ever stored in the repository.
   - GitHub Actions deployment workflows synthesize `wrangler.toml` ephemerally during builds from encrypted GitHub Actions Secrets and sync `ENCRYPTION_KEY` / `SESSION_SIGNING_KEY` directly to Cloudflare Worker Secrets.

---

## Data Storage & Retention Model

| Data Category | Stored in Cloudflare D1? | Stored in Browser Storage (`localStorage` / `sessionStorage`)? | Lifecycle & Protection |
| --- | --- | --- | --- |
| **Customer Databricks Secret Values** (`secrets/get`, `secrets/put`) | **NEVER** | **NEVER** | Fetched live on demand per key only when revealed; held solely in ephemeral JS memory while visible; cleared on hide, scope switch, workspace switch, or disconnect; sent with `Cache-Control: no-store, no-cache, must-revalidate, private`. |
| **Databricks Scope Names, Secret Keys & ACLs** | **NEVER** | **NEVER** | Queried live per request from Databricks `/api/2.0/secrets/*`. Only a short-lived (`60s`) per-isolate scope-backend lookup map (`scopeBackendCache`) exists transiently in Worker RAM. |
| **Databricks Account Metadata** (`displayName`, `workspaceOrgId`) | **NEVER** | **NEVER** | Queried live per active session via SCIM `/api/2.0/preview/scim/v2/Me` and returned only to the active UI view. |
| **Service Principal `client_secret`** | **YES (Encrypted, Write-Only)** | **NEVER** | Encrypted in the Worker via Web Crypto `AES-256-GCM` using a 256-bit `ENCRYPTION_KEY` secret, fresh 96-bit random IV per write, and Authenticated Associated Data (`${ownerId}:${spId}:v${keyVersion}`). Never returned by any API endpoint after submission. |
| **Service Principal `client_id` & Workspace Hosts** | **YES** (scoped by `owner_id`) | **NEVER** | Associated with an opaque session owner UUID in D1 (`service_principals` and `workspaces` tables). Deleted immediately on disconnect (`POST /api/connections/disconnect` cascades via foreign keys). |
| **Databricks OAuth Access Tokens** | **NEVER** | **NEVER** | Exchanged server-side via `POST /oidc/v1/token` (`client_credentials`), held only in ephemeral Worker isolate memory (`tokenCache`) with a 60s expiry safety buffer, never sent to the browser, and cleared on disconnect or secret rotation. |
| **Session Identifier** | **YES** (`users.id` UUID) | **NEVER** (`HttpOnly` cookie only) | Signed HMAC-SHA256 (`HS256`) JWT with 7-day TTL stored inside a `__Host-dbx_session` (`HttpOnly; Secure; SameSite=Strict; Path=/`) cookie. |

### Cloudflare D1 Schema (`0001_initial_schema.sql`)

Three relational tables enforce owner isolation with `ON DELETE CASCADE`:

- `users` (`id`, `auth_provider`, `external_subject`, `created_at`, `last_seen_at`)
- `service_principals` (`id`, `owner_id`, `label`, `client_id`, `client_secret_ciphertext`, `client_secret_iv`, `key_version`, `created_at`, `updated_at`)
- `workspaces` (`id`, `owner_id`, `service_principal_id`, `label`, `workspace_host`, `cloud_provider`, `created_at`)

Disconnecting from the UI executes `DELETE FROM users WHERE id = ?`, purging the user row, encrypted Service Principal credentials, and workspace host records from D1 while clearing the session cookie and Worker isolate caches.

---

## Security Controls

- **Strict SSRF Prevention (`apps/worker/src/security/ssrf.ts`):** Rejects non-HTTPS schemes, embedded URL userinfo (`@`), non-443 ports, IPv4/IPv6 literals, `localhost`, `.local`/`.internal`, trailing dots, non-ASCII/punycode lookalikes, and any domain outside official Databricks suffixes (`*.azuredatabricks.net`, `*.cloud.databricks.com`, `*.gcp.databricks.com`, `*.databricks.us`, `*.databricks.mil`).
- **CSRF & Origin Enforcement (`apps/worker/src/security/session.ts`):** State-changing requests (`POST`, `PUT`, `DELETE`) require an exact `Origin` match against `ALLOWED_ORIGIN`, `X-Requested-With: secret-console-ui`, and reject `Sec-Fetch-Site: cross-site`.
- **Rate Limiting & Payload Bounds (`apps/worker/src/index.ts`):** Sliding-window rate limiting protects authentication (`15/min` per IP on `POST /api/connections`), secret rotation (`15/min` per owner), and secret reveal (`60/min` per owner), alongside 256 KB max JSON request bodies and strict HTTP method filtering (`405`).
- **Log Redaction & Static Analysis (`redaction.ts`, CI, CodeQL):** Error messages scrub Bearer tokens, `dapi...` PATs, and JWT strings before returning responses. Every push/PR runs Gitleaks secret scanning, frontend CSP/storage invariant checks, TypeScript/Vitest security unit tests, D1 SQL validation, and CodeQL SAST across JS/TS, Python, and Actions.

---

## Repository Structure

```text
├── .github/workflows/
│   ├── ci.yml                  # Secret scan (Gitleaks), frontend CSP lint, D1 SQL check, tsc & Vitest
│   ├── codeql.yml              # CodeQL SAST scanning (JS/TS, Python, Actions)
│   ├── deploy-frontend.yml     # Frontend verification & deployment -> Cloudflare Pages
│   └── deploy-backend.yml      # Backend tests, D1 migrations & deployment -> Cloudflare Workers
├── apps/
│   ├── web/
│   │   ├── functions/api/      # Pages Function proxy forwarding /api/* via Service Binding
│   │   ├── public/             # Static Databricks dark-mode UI (zero runtime dependencies)
│   │   └── wrangler.example.toml
│   └── worker/
│       ├── migrations/         # Cloudflare D1 SQL schema migrations
│       ├── src/                # TypeScript Worker BFF (crypto, SSRF, session, rate limit, proxy)
│       ├── test/               # Vitest security & unit tests
│       └── wrangler.example.toml
├── scripts/
│   └── dev_server.py           # Local SPA static preview server
├── .env.example
├── CONTRIBUTING.md
├── LICENSE
└── SECURITY.md
```

---

## Self-Hosting on Cloudflare

1. **Create a D1 database:**
   ```bash
   cd apps/worker
   cp wrangler.example.toml wrangler.toml
   npx wrangler d1 create <your-d1-database-name>
   ```
   Update `database_name`, `database_id`, `name`, and `ALLOWED_ORIGIN` in `apps/worker/wrangler.toml` (git-ignored).

2. **Configure Worker Secrets:**
   ```bash
   openssl rand -base64 32 | npx wrangler secret put ENCRYPTION_KEY
   openssl rand -base64 48 | npx wrangler secret put SESSION_SIGNING_KEY
   ```

3. **Apply D1 Migrations & Deploy Backend Worker:**
   ```bash
   npx wrangler d1 migrations apply <your-d1-database-name> --remote
   npx wrangler deploy
   ```

4. **Deploy Frontend to Cloudflare Pages:**
   ```bash
   cd ../web
   cp wrangler.example.toml wrangler.toml
   # Set your Pages project name and Worker service binding name in wrangler.toml
   npx wrangler pages deploy public --project-name=<your-pages-project-name>
   ```

5. **GitHub Actions CI/CD Secrets:**
   To deploy via GitHub Actions without committing hosting identifiers, configure these repository secrets:
   - `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
   - `CF_PAGES_PROJECT`, `CF_WORKER_NAME`, `CF_D1_NAME`, `CF_D1_ID`, `CF_ALLOWED_ORIGIN`
   - `WORKER_ENCRYPTION_KEY`, `WORKER_SESSION_SIGNING_KEY`

---

## Local UI Development

```bash
python scripts/dev_server.py
```

Note: Live `/api/*` endpoints require running the Cloudflare Worker locally (`cd apps/worker && npx wrangler dev`) or deploying to Cloudflare Pages + Workers.
