# Databricks Secret Scope — Cloudflare Worker BFF (Phase 2)

This directory holds the Cloudflare Worker configuration and Cloudflare D1 migrations for the Backend-for-Frontend (BFF) API proxy.

## Security Contract

- **No customer secret storage:** Databricks scope secrets are never persisted in D1, KV, or logs.
- **No account metadata storage:** Databricks Service Principal account details are retrieved live via `/oidc/v1/token` and `/api/2.0/preview/scim/v2/Me`.
- **Encrypted SP Credentials:** `client_secret` is encrypted via Web Crypto `AES-256-GCM` using `ENCRYPTION_KEY` (stored as a Cloudflare Worker secret via `wrangler secret put ENCRYPTION_KEY`) and write-only at the API boundary.
