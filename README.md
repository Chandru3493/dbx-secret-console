# DBX Secret Console

An open-source web interface for viewing, creating, updating, and deleting **Databricks Secret Scopes**, **Secrets**, and **Scope ACLs** using Databricks' native Secrets REST API (`v2.0`).

- **Architecture:** Cloudflare Pages (Frontend + `/api/*` Service Binding proxy) + Cloudflare Workers (BFF API) + Cloudflare D1 (Encrypted credential store)

---

## Key Features

- **Multi-workspace switching:** Register one Workspace Admin Service Principal across multiple AWS, Azure, or GCP Databricks workspace hosts and switch between them.
- **On-demand secret reveal:** Secret keys are listed via `/api/2.0/secrets/list`; values remain masked by default and are fetched live via `/api/2.0/secrets/get` only when revealed.
- **Full Databricks-backed CRUD & ACLs:** Create/delete secret scopes, put/update secrets, delete secrets, and manage `READ`/`WRITE`/`MANAGE` scope ACLs.
- **Azure Key Vault scope guard:** Externally backed scopes display only the scope name, Key Vault metadata, and a read-only warning preventing unsupported mutations.
- **Zero customer secret storage:** Customer secret values and Databricks account metadata are never stored in D1, Worker logs, or browser storage. Service Principal `client_secret` values are write-only and encrypted at rest using `AES-256-GCM`.

---

## Repository Structure

```text
├── .github/workflows/
│   ├── ci.yml                  # PR checks (Gitleaks, frontend CSP lint, Worker tests)
│   ├── codeql.yml              # CodeQL SAST scanning (JS/TS, Python, Actions)
│   ├── deploy-frontend.yml     # Frontend CI/CD -> Cloudflare Pages
│   └── deploy-backend.yml      # Backend CI/CD -> Cloudflare D1 migrations & Worker BFF
├── apps/
│   ├── web/
│   │   ├── functions/api/      # Pages Function proxy forwarding /api/* via Service Binding
│   │   ├── public/             # Static Databricks dark-mode UI (zero runtime dependencies)
│   │   └── wrangler.example.toml
│   └── worker/
│       ├── migrations/         # Cloudflare D1 SQL migrations
│       ├── src/                # TypeScript Worker BFF (crypto, SSRF, session, Databricks proxy)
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
   # Set your Pages project name and Worker service name in wrangler.toml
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

Note: Live `/api/*` endpoints require running the Cloudflare Worker (`cd apps/worker && npx wrangler dev`) or deploying to Cloudflare Pages + Workers.
