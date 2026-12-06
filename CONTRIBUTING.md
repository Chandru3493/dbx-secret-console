# Contributing to DBX Secret Console

Thank you for helping improve DBX Secret Console!

## Repository Layout

- `apps/web/public/` — Static frontend (Cloudflare Pages, zero runtime npm dependencies)
- `apps/web/functions/` — Cloudflare Pages Function `/api/*` proxy to the backend Worker
- `apps/worker/` — Cloudflare Worker Backend-for-Frontend (TypeScript + D1 + Vitest)
- `scripts/dev_server.py` — Local SPA static development server

## Development Guidelines

1. **Maintain CSP compliance:** Do not add `localStorage`, `sessionStorage`, `eval`, `innerHTML`, or inline `style` attributes in `apps/web/public/src/`.
2. **Never store or log secrets:** All Databricks secret payloads and OAuth tokens must remain strictly unlogged and unpersisted.
3. **Run checks before opening a PR:**
   - Frontend: verify CSP & storage checks pass.
   - Backend: run `npm install && npm run typecheck && npm test` inside `apps/worker/`.
