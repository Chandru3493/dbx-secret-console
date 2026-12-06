export interface Env {
  DB: D1Database;
  ENCRYPTION_KEY: string;
  SESSION_SIGNING_KEY: string;
  ALLOWED_ORIGIN: string;
  CUSTOM_ALLOWED_HOST_SUFFIXES?: string;
}

export interface SessionClaims {
  sub: string;
  iat: number;
  exp: number;
}

export interface StoredServicePrincipal {
  id: string;
  owner_id: string;
  label: string;
  client_id: string;
  client_secret_ciphertext: string;
  client_secret_iv: string;
  key_version: number;
  created_at: number;
  updated_at: number;
}

export interface StoredWorkspace {
  id: string;
  owner_id: string;
  service_principal_id: string;
  label: string;
  workspace_host: string;
  cloud_provider: string;
  created_at: number;
}
