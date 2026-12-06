# Security Policy

## Security Architecture

DBX Secret Console is designed around minimal data retention:

- **Zero customer secret storage:** Databricks secret values are fetched live on demand via `GET /api/2.0/secrets/get` and are never written to D1, KV, logs, or browser storage.
- **Zero account metadata persistence:** Databricks Service Principal profile details are queried live per session and never written to the database.
- **Encrypted credentials at rest:** Service Principal `client_secret` values are write-only and encrypted in Cloudflare Workers using `AES-256-GCM` with per-record random IVs and authenticated associated data (`owner_id:service_principal_id:key_version`) before persisting in Cloudflare D1.
- **Same-origin API proxy & strict cookies:** Cloudflare Pages Functions forward `/api/*` directly to the Worker BFF via Service Binding, enabling `__Host-` `HttpOnly; Secure; SameSite=Strict` cookies and strict `connect-src 'self'` CSP.
- **SSRF enforcement:** Workspace hosts are strictly restricted to HTTPS Databricks domains (`*.azuredatabricks.net`, `*.cloud.databricks.com`, `*.gcp.databricks.com`, `*.databricks.us`, `*.databricks.mil`), rejecting IP literals, private hostnames, custom ports, and embedded credentials.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities. Report suspected vulnerabilities privately to the repository maintainers via GitHub Private Vulnerability Reporting (Security Advisories) with reproduction details and impact assessment.
