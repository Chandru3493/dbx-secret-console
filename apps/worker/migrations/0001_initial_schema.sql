-- ============================================================================
-- Databricks Secret Scope Manager — Initial Cloudflare D1 Schema
--
-- SECURITY INVARIANT:
--   This schema stores ONLY authenticated user identity, encrypted Service
--   Principal credentials, and authorized Workspace Host mappings.
--   NO Databricks scope names, secret keys, secret values, or live Databricks
--   account metadata are ever stored in this database.
-- ============================================================================

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  auth_provider TEXT NOT NULL,
  external_subject TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  UNIQUE(auth_provider, external_subject)
);

CREATE TABLE IF NOT EXISTS service_principals (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT 'Default Service Principal',
  client_id TEXT NOT NULL,
  client_secret_ciphertext TEXT NOT NULL,
  client_secret_iv TEXT NOT NULL,
  key_version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sp_owner ON service_principals(owner_id);

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  service_principal_id TEXT NOT NULL,
  label TEXT NOT NULL,
  workspace_host TEXT NOT NULL,
  cloud_provider TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (service_principal_id) REFERENCES service_principals(id) ON DELETE CASCADE,
  UNIQUE(owner_id, service_principal_id, workspace_host)
);

CREATE INDEX IF NOT EXISTS idx_ws_owner_sp ON workspaces(owner_id, service_principal_id);
