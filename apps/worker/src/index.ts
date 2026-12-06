import { decryptSecret, encryptSecret } from "./crypto/envelope";
import { DatabricksApiError, databricksFetch, fetchLiveAccountInfo } from "./databricks/client";
import { getWorkspaceAccessToken, invalidateOwnerTokens, seedWorkspaceAccessToken } from "./databricks/oauth";
import { sanitizeErrorMessage } from "./security/redaction";
import {
  buildClearSessionCookie,
  buildSetSessionCookie,
  extractSessionCookie,
  signSessionToken,
  verifyCsrfAndOrigin,
  verifySessionToken,
} from "./security/session";
import { HostValidationError, validateWorkspaceHost } from "./security/ssrf";
import { Env, StoredServicePrincipal, StoredWorkspace } from "./types";

const SCOPE_KEY_REGEX = /^[a-zA-Z0-9._-]{1,128}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_SECRET_BYTES = 128 * 1024;
const MAX_REQUEST_BODY_BYTES = 256 * 1024;
const SCOPE_CACHE_TTL_MS = 60_000;

function isValidIdentifier(val: string): boolean {
  return SCOPE_KEY_REGEX.test(val) && val !== "." && val !== "..";
}

function isValidUuid(val: string): boolean {
  return UUID_REGEX.test(val);
}

// Lightweight per-isolate sliding-window rate limiter.
const rateBuckets = new Map<string, number[]>();

function isRateLimited(bucketKey: string, maxRequests: number, windowMs = 60_000): boolean {
  const now = Date.now();
  const cutoff = now - windowMs;
  const recent = (rateBuckets.get(bucketKey) || []).filter((ts) => ts > cutoff);
  if (recent.length >= maxRequests) {
    rateBuckets.set(bucketKey, recent);
    return true;
  }
  recent.push(now);
  rateBuckets.set(bucketKey, recent);
  return false;
}

// Ephemeral per-isolate cache of scopeName -> backend_type (no secret keys or values).
const scopeBackendCache = new Map<string, { expiresAt: number; backends: Map<string, string> }>();

function cacheScopes(ownerId: string, wsId: string, scopes: Array<{ name: string; backend_type: string }>) {
  const backends = new Map<string, string>();
  for (const s of scopes) {
    backends.set(s.name, s.backend_type);
  }
  scopeBackendCache.set(`${ownerId}:${wsId}`, {
    expiresAt: Date.now() + SCOPE_CACHE_TTL_MS,
    backends,
  });
}

function invalidateScopeCache(ownerId: string, wsId?: string) {
  if (wsId) {
    scopeBackendCache.delete(`${ownerId}:${wsId}`);
    return;
  }
  const prefix = `${ownerId}:`;
  for (const key of scopeBackendCache.keys()) {
    if (key.startsWith(prefix)) scopeBackendCache.delete(key);
  }
}

function jsonResponse(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
      Pragma: "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      ...extraHeaders,
    },
  });
}

function errorResponse(message: string, status = 400): Response {
  return jsonResponse({ error: sanitizeErrorMessage(message) }, status);
}

class InvalidJsonBodyError extends Error {
  readonly reason: string;

  constructor(reason = "Invalid JSON request body.") {
    super(reason);
    this.reason = reason;
  }
}

async function readJsonBody<T extends Record<string, unknown>>(request: Request): Promise<T> {
  const contentLength = Number(request.headers.get("Content-Length") || "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BODY_BYTES) {
    throw new InvalidJsonBodyError("Request body exceeds 256 KB limit.");
  }

  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_REQUEST_BODY_BYTES) {
    throw new InvalidJsonBodyError("Request body exceeds 256 KB limit.");
  }

  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new InvalidJsonBodyError("JSON body must be an object.");
    }
    return parsed as T;
  } catch (e) {
    if (e instanceof InvalidJsonBodyError) throw e;
    throw new InvalidJsonBodyError();
  }
}

async function requireAuthenticatedOwner(request: Request, env: Env): Promise<string | null> {
  const token = extractSessionCookie(request);
  if (!token) return null;
  const claims = await verifySessionToken(token, env.SESSION_SIGNING_KEY);
  return claims ? claims.sub : null;
}

async function loadOwnerVault(env: Env, ownerId: string) {
  const [spRes, wsRes] = await env.DB.batch([
    env.DB.prepare(
      "SELECT id, owner_id, label, client_id, client_secret_ciphertext, client_secret_iv, key_version, created_at, updated_at FROM service_principals WHERE owner_id = ? LIMIT 1"
    ).bind(ownerId),
    env.DB.prepare(
      "SELECT id, owner_id, service_principal_id, label, workspace_host, cloud_provider, created_at FROM workspaces WHERE owner_id = ? ORDER BY created_at ASC"
    ).bind(ownerId),
  ]);

  const sp = (spRes.results?.[0] as StoredServicePrincipal | undefined) || null;
  if (!sp) return null;

  const workspaces = ((wsRes.results || []) as StoredWorkspace[]).filter(
    (w) => w.service_principal_id === sp.id
  );

  return { sp, workspaces };
}

async function getWorkspaceContext(env: Env, ownerId: string, wsId: string) {
  const vault = await loadOwnerVault(env, ownerId);
  if (!vault) {
    throw new DatabricksApiError(401, "UNAUTHENTICATED", "No Service Principal connected.");
  }
  const ws = vault.workspaces.find((w) => w.id === wsId);
  if (!ws) {
    throw new DatabricksApiError(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");
  }
  const clientSecret = await decryptSecret(
    vault.sp.client_secret_ciphertext,
    vault.sp.client_secret_iv,
    env.ENCRYPTION_KEY,
    `${ownerId}:${vault.sp.id}:v${vault.sp.key_version}`
  );
  const { accessToken, expiresAtMs } = await getWorkspaceAccessToken(
    ws.workspace_host,
    vault.sp.client_id,
    clientSecret,
    `${ownerId}:${ws.id}`
  );

  return { sp: vault.sp, ws, accessToken, expiresAtMs };
}

async function fetchScopesList(workspaceHost: string, accessToken: string) {
  const res = await databricksFetch<{
    scopes?: Array<{
      name: string;
      backend_type: string;
      keyvault_metadata?: { resource_id?: string; dns_name?: string };
    }>;
  }>(workspaceHost, "/api/2.0/secrets/scopes/list", accessToken, "GET");
  return res.scopes || [];
}

async function resolveScopeBackendType(
  ownerId: string,
  wsId: string,
  workspaceHost: string,
  accessToken: string,
  scopeName: string
): Promise<string | null> {
  const cacheKey = `${ownerId}:${wsId}`;
  const cached = scopeBackendCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    const hit = cached.backends.get(scopeName);
    if (hit) return hit;
  }

  const scopes = await fetchScopesList(workspaceHost, accessToken);
  cacheScopes(ownerId, wsId, scopes);
  return scopes.find((s) => s.name === scopeName)?.backend_type || null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();

    if (!path.startsWith("/api/")) {
      return errorResponse("Not found", 404);
    }

    if (!["GET", "POST", "PUT", "DELETE", "HEAD"].includes(method)) {
      return errorResponse("Method not allowed.", 405);
    }

    if (path === "/api/health" && method === "GET") {
      return jsonResponse({ ok: true });
    }

    if (!verifyCsrfAndOrigin(request, env.ALLOWED_ORIGIN)) {
      return errorResponse("Forbidden origin or missing CSRF header.", 403);
    }

    const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";

    try {
      // GET /api/session
      if (path === "/api/session" && method === "GET") {
        const ownerId = await requireAuthenticatedOwner(request, env);
        if (!ownerId) {
          return jsonResponse({ connected: false });
        }
        const vault = await loadOwnerVault(env, ownerId);
        if (!vault || vault.workspaces.length === 0) {
          return jsonResponse({ connected: false });
        }
        return jsonResponse({
          connected: true,
          servicePrincipal: {
            id: vault.sp.id,
            clientId: vault.sp.client_id,
            hasSecret: true,
            updatedAt: vault.sp.updated_at,
          },
          workspaces: vault.workspaces.map((w) => ({
            id: w.id,
            label: w.label,
            workspaceHost: w.workspace_host,
            cloud: w.cloud_provider,
          })),
        });
      }

      // POST /api/connections
      if (path === "/api/connections" && method === "POST") {
        if (isRateLimited(`connect:${clientIp}`, 15, 60_000)) {
          return errorResponse("Too many connection attempts. Please wait a minute.", 429);
        }
        const body = await readJsonBody<{
          clientId?: string;
          clientSecret?: string;
          hosts?: Array<{ label?: string; workspaceHost?: string }>;
        }>(request);

        const clientId = (body.clientId || "").trim();
        const clientSecret = (body.clientSecret || "").trim();
        if (!clientId || clientId.length < 6 || clientId.length > 128) {
          return errorResponse("Valid Service Principal Client ID is required.", 400);
        }
        if (!clientSecret || clientSecret.length < 8 || clientSecret.length > 4096) {
          return errorResponse("Valid Service Principal Client Secret is required.", 400);
        }
        if (!Array.isArray(body.hosts) || body.hosts.length === 0 || body.hosts.length > 20) {
          return errorResponse("Provide between 1 and 20 workspace hosts.", 400);
        }

        const validatedHosts = [];
        const seen = new Set<string>();
        for (const h of body.hosts) {
          const check = validateWorkspaceHost(h.workspaceHost || "", env.CUSTOM_ALLOWED_HOST_SUFFIXES || "");
          if (seen.has(check.normalizedHost)) {
            return errorResponse(`Duplicate workspace host: ${check.normalizedHost}`, 400);
          }
          seen.add(check.normalizedHost);
          validatedHosts.push({
            label: ((h.label || "").trim() || `${check.cloud} Workspace`).slice(0, 64),
            workspaceHost: check.normalizedHost,
            cloud: check.cloud,
          });
        }

        // Verify live Databricks OAuth credentials against the first workspace before saving
        const firstToken = await getWorkspaceAccessToken(
          validatedHosts[0].workspaceHost,
          clientId,
          clientSecret
        );
        const initialScopes = await fetchScopesList(
          validatedHosts[0].workspaceHost,
          firstToken.accessToken
        );

        let ownerId = await requireAuthenticatedOwner(request, env);
        const now = Date.now();
        const dbStmts: D1PreparedStatement[] = [];

        if (!ownerId) {
          ownerId = crypto.randomUUID();
          dbStmts.push(
            env.DB.prepare(
              "INSERT INTO users (id, auth_provider, external_subject, created_at, last_seen_at) VALUES (?, 'vault_session', ?, ?, ?)"
            ).bind(ownerId, ownerId, now, now)
          );
        } else {
          invalidateOwnerTokens(ownerId);
          invalidateScopeCache(ownerId);
          dbStmts.push(
            env.DB.prepare("DELETE FROM service_principals WHERE owner_id = ?").bind(ownerId),
            env.DB.prepare("UPDATE users SET last_seen_at = ? WHERE id = ?").bind(now, ownerId)
          );
        }

        const spId = crypto.randomUUID();
        const { ciphertextBase64, ivBase64 } = await encryptSecret(
          clientSecret,
          env.ENCRYPTION_KEY,
          `${ownerId}:${spId}:v1`
        );

        dbStmts.push(
          env.DB.prepare(
            "INSERT INTO service_principals (id, owner_id, label, client_id, client_secret_ciphertext, client_secret_iv, key_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)"
          ).bind(spId, ownerId, "Primary Service Principal", clientId, ciphertextBase64, ivBase64, now, now)
        );

        const createdWorkspaces = [];
        for (const h of validatedHosts) {
          const wsId = crypto.randomUUID();
          dbStmts.push(
            env.DB.prepare(
              "INSERT INTO workspaces (id, owner_id, service_principal_id, label, workspace_host, cloud_provider, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
            ).bind(wsId, ownerId, spId, h.label, h.workspaceHost, h.cloud, now)
          );
          createdWorkspaces.push({
            id: wsId,
            label: h.label,
            workspaceHost: h.workspaceHost,
            cloud: h.cloud,
          });
        }

        await env.DB.batch(dbStmts);

        if (createdWorkspaces[0]) {
          seedWorkspaceAccessToken(`${ownerId}:${createdWorkspaces[0].id}`, firstToken);
          cacheScopes(ownerId, createdWorkspaces[0].id, initialScopes);
        }

        const sessionToken = await signSessionToken(ownerId, env.SESSION_SIGNING_KEY);
        return jsonResponse(
          {
            servicePrincipal: { id: spId, clientId, hasSecret: true, updatedAt: now },
            workspaces: createdWorkspaces,
            initialScopes,
          },
          200,
          { "Set-Cookie": buildSetSessionCookie(sessionToken) }
        );
      }

      // POST /api/connections/disconnect
      if (path === "/api/connections/disconnect" && method === "POST") {
        const ownerId = await requireAuthenticatedOwner(request, env);
        if (ownerId) {
          invalidateOwnerTokens(ownerId);
          invalidateScopeCache(ownerId);
          await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(ownerId).run();
        }
        return jsonResponse({ ok: true }, 200, { "Set-Cookie": buildClearSessionCookie() });
      }

      // All endpoints below require authenticated session
      const ownerId = await requireAuthenticatedOwner(request, env);
      if (!ownerId) {
        return errorResponse("Authentication required.", 401);
      }

      // PUT /api/connections/secret
      if (path === "/api/connections/secret" && method === "PUT") {
        if (isRateLimited(`rotate:${ownerId}`, 15, 60_000)) {
          return errorResponse("Too many secret rotation attempts. Please wait.", 429);
        }
        const body = await readJsonBody<{ clientSecret?: string }>(request);
        const newSecret = (body.clientSecret || "").trim();
        if (!newSecret || newSecret.length < 8 || newSecret.length > 4096) {
          return errorResponse("Valid Client Secret is required.", 400);
        }

        const vault = await loadOwnerVault(env, ownerId);
        if (!vault || vault.workspaces.length === 0) {
          return errorResponse("No Service Principal connected.", 404);
        }

        // Verify the new secret against primary workspace before overwriting
        await getWorkspaceAccessToken(
          vault.workspaces[0].workspace_host,
          vault.sp.client_id,
          newSecret
        );

        const now = Date.now();
        const { ciphertextBase64, ivBase64 } = await encryptSecret(
          newSecret,
          env.ENCRYPTION_KEY,
          `${ownerId}:${vault.sp.id}:v${vault.sp.key_version}`
        );

        await env.DB.prepare(
          "UPDATE service_principals SET client_secret_ciphertext = ?, client_secret_iv = ?, updated_at = ? WHERE id = ? AND owner_id = ?"
        )
          .bind(ciphertextBase64, ivBase64, now, vault.sp.id, ownerId)
          .run();

        invalidateOwnerTokens(ownerId);
        return jsonResponse({
          id: vault.sp.id,
          clientId: vault.sp.client_id,
          hasSecret: true,
          updatedAt: now,
        });
      }

      // POST /api/workspaces
      if (path === "/api/workspaces" && method === "POST") {
        const body = await readJsonBody<{ label?: string; workspaceHost?: string }>(request);
        const check = validateWorkspaceHost(
          body.workspaceHost || "",
          env.CUSTOM_ALLOWED_HOST_SUFFIXES || ""
        );
        const vault = await loadOwnerVault(env, ownerId);
        if (!vault) return errorResponse("No Service Principal connected.", 404);

        if (vault.workspaces.some((w) => w.workspace_host === check.normalizedHost)) {
          return errorResponse("This workspace host is already connected.", 409);
        }

        const clientSecret = await decryptSecret(
          vault.sp.client_secret_ciphertext,
          vault.sp.client_secret_iv,
          env.ENCRYPTION_KEY,
          `${ownerId}:${vault.sp.id}:v${vault.sp.key_version}`
        );

        // Verify the stored SP actually has access to the newly added workspace
        const tok = await getWorkspaceAccessToken(
          check.normalizedHost,
          vault.sp.client_id,
          clientSecret
        );
        await databricksFetch(check.normalizedHost, "/api/2.0/secrets/scopes/list", tok.accessToken, "GET");

        const wsId = crypto.randomUUID();
        const label = ((body.label || "").trim() || `${check.cloud} Workspace`).slice(0, 64);
        const now = Date.now();

        await env.DB.prepare(
          "INSERT INTO workspaces (id, owner_id, service_principal_id, label, workspace_host, cloud_provider, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
        )
          .bind(wsId, ownerId, vault.sp.id, label, check.normalizedHost, check.cloud, now)
          .run();

        return jsonResponse({
          id: wsId,
          label,
          workspaceHost: check.normalizedHost,
          cloud: check.cloud,
        });
      }

      // DELETE /api/workspaces/:wsId
      const wsDeleteMatch = path.match(/^\/api\/workspaces\/([^/]+)$/);
      if (wsDeleteMatch && method === "DELETE") {
        const wsId = decodeURIComponent(wsDeleteMatch[1]);
        if (!isValidUuid(wsId)) return errorResponse("Invalid workspace ID.", 400);
        const vault = await loadOwnerVault(env, ownerId);
        if (!vault) return errorResponse("Not found", 404);
        if (!vault.workspaces.some((w) => w.id === wsId)) {
          return errorResponse("Workspace not found.", 404);
        }
        if (vault.workspaces.length <= 1) {
          return errorResponse("Keep at least one workspace connected.", 400);
        }
        await env.DB.prepare("DELETE FROM workspaces WHERE id = ? AND owner_id = ?")
          .bind(wsId, ownerId)
          .run();
        invalidateOwnerTokens(ownerId);
        invalidateScopeCache(ownerId, wsId);
        return jsonResponse({ ok: true });
      }

      // GET /api/workspaces/:wsId/account
      const accountMatch = path.match(/^\/api\/workspaces\/([^/]+)\/account$/);
      if (accountMatch && method === "GET") {
        const wsId = decodeURIComponent(accountMatch[1]);
        if (!isValidUuid(wsId)) return errorResponse("Invalid workspace ID.", 400);
        const ctx = await getWorkspaceContext(env, ownerId, wsId);
        const info = await fetchLiveAccountInfo(
          ctx.ws.workspace_host,
          ctx.sp.client_id,
          ctx.accessToken,
          ctx.expiresAtMs
        );
        return jsonResponse(info);
      }

      // GET /api/workspaces/:wsId/scopes
      const scopesListMatch = path.match(/^\/api\/workspaces\/([^/]+)\/scopes$/);
      if (scopesListMatch && method === "GET") {
        const wsId = decodeURIComponent(scopesListMatch[1]);
        if (!isValidUuid(wsId)) return errorResponse("Invalid workspace ID.", 400);
        const ctx = await getWorkspaceContext(env, ownerId, wsId);
        const scopes = await fetchScopesList(ctx.ws.workspace_host, ctx.accessToken);
        cacheScopes(ownerId, wsId, scopes);
        return jsonResponse({ scopes });
      }

      // POST /api/workspaces/:wsId/scopes
      if (scopesListMatch && method === "POST") {
        const wsId = decodeURIComponent(scopesListMatch[1]);
        if (!isValidUuid(wsId)) return errorResponse("Invalid workspace ID.", 400);
        const body = await readJsonBody<{
          scope?: string;
          scope_backend_type?: string;
          initial_manage_principal?: string;
          backend_azure_keyvault?: { resource_id?: string; dns_name?: string };
        }>(request);

        const scopeName = (body.scope || "").trim();
        if (!isValidIdentifier(scopeName)) {
          return errorResponse("Invalid scope name (1-128 chars: alphanumeric, -, _, .).", 400);
        }

        const backendType = body.scope_backend_type || "DATABRICKS";
        if (backendType !== "DATABRICKS" && backendType !== "AZURE_KEYVAULT") {
          return errorResponse("scope_backend_type must be DATABRICKS or AZURE_KEYVAULT.", 400);
        }

        if (body.initial_manage_principal && body.initial_manage_principal !== "users") {
          return errorResponse("initial_manage_principal only supports 'users'.", 400);
        }

        let validatedAkv: { resource_id: string; dns_name: string } | undefined;
        if (backendType === "AZURE_KEYVAULT") {
          const resourceId = (body.backend_azure_keyvault?.resource_id || "").trim();
          const dnsName = (body.backend_azure_keyvault?.dns_name || "").trim();
          if (!resourceId.startsWith("/subscriptions/") || resourceId.length > 512) {
            return errorResponse("Invalid Azure Key Vault Resource ID.", 400);
          }
          try {
            const akvUrl = new URL(dnsName);
            if (akvUrl.protocol !== "https:" || !akvUrl.hostname.endsWith(".vault.azure.net")) {
              return errorResponse("Invalid Azure Key Vault DNS name.", 400);
            }
          } catch {
            return errorResponse("Invalid Azure Key Vault DNS URL.", 400);
          }
          validatedAkv = { resource_id: resourceId, dns_name: dnsName };
        }

        const ctx = await getWorkspaceContext(env, ownerId, wsId);
        await databricksFetch(ctx.ws.workspace_host, "/api/2.0/secrets/scopes/create", ctx.accessToken, "POST", {
          scope: scopeName,
          scope_backend_type: backendType,
          ...(body.initial_manage_principal ? { initial_manage_principal: "users" } : {}),
          ...(validatedAkv ? { backend_azure_keyvault: validatedAkv } : {}),
        });
        invalidateScopeCache(ownerId, wsId);
        return jsonResponse({});
      }

      // DELETE /api/workspaces/:wsId/scopes/:scope
      const scopeMatch = path.match(/^\/api\/workspaces\/([^/]+)\/scopes\/([^/]+)$/);
      if (scopeMatch && method === "DELETE") {
        const wsId = decodeURIComponent(scopeMatch[1]);
        const scopeName = decodeURIComponent(scopeMatch[2]);
        if (!isValidUuid(wsId) || !isValidIdentifier(scopeName)) {
          return errorResponse("Invalid workspace or scope name.", 400);
        }
        const ctx = await getWorkspaceContext(env, ownerId, wsId);
        await databricksFetch(ctx.ws.workspace_host, "/api/2.0/secrets/scopes/delete", ctx.accessToken, "POST", {
          scope: scopeName,
        });
        invalidateScopeCache(ownerId, wsId);
        return jsonResponse({});
      }

      // GET/PUT /api/workspaces/:wsId/scopes/:scope/secrets
      const secretsCollectionMatch = path.match(/^\/api\/workspaces\/([^/]+)\/scopes\/([^/]+)\/secrets$/);
      if (secretsCollectionMatch && method === "GET") {
        const wsId = decodeURIComponent(secretsCollectionMatch[1]);
        const scopeName = decodeURIComponent(secretsCollectionMatch[2]);
        if (!isValidUuid(wsId) || !isValidIdentifier(scopeName)) {
          return errorResponse("Invalid workspace or scope name.", 400);
        }

        const ctx = await getWorkspaceContext(env, ownerId, wsId);
        const backendType = await resolveScopeBackendType(
          ownerId,
          wsId,
          ctx.ws.workspace_host,
          ctx.accessToken,
          scopeName
        );
        if (!backendType) return errorResponse(`Scope "${scopeName}" not found.`, 404);
        if (backendType !== "DATABRICKS") {
          return jsonResponse({ secrets: [], backend_type: backendType });
        }

        const res = await databricksFetch<{ secrets?: Array<{ key: string; last_updated_timestamp: number }> }>(
          ctx.ws.workspace_host,
          `/api/2.0/secrets/list?scope=${encodeURIComponent(scopeName)}`,
          ctx.accessToken,
          "GET"
        );
        return jsonResponse({ secrets: res.secrets || [] });
      }

      if (secretsCollectionMatch && method === "PUT") {
        const wsId = decodeURIComponent(secretsCollectionMatch[1]);
        const scopeName = decodeURIComponent(secretsCollectionMatch[2]);
        if (!isValidUuid(wsId) || !isValidIdentifier(scopeName)) {
          return errorResponse("Invalid workspace or scope name.", 400);
        }

        const body = await readJsonBody<{
          key?: string;
          string_value?: string;
          bytes_value?: string;
        }>(request);

        const key = (body.key || "").trim();
        if (!isValidIdentifier(key)) return errorResponse("Invalid secret key.", 400);

        const hasString = typeof body.string_value === "string";
        const hasBytes = typeof body.bytes_value === "string";
        if (hasString === hasBytes) {
          return errorResponse("Provide exactly one of string_value or bytes_value.", 400);
        }

        const byteLen = hasString
          ? new TextEncoder().encode(body.string_value!).length
          : Math.floor(((body.bytes_value || "").replace(/\s+/g, "").length * 3) / 4);
        if (byteLen > MAX_SECRET_BYTES) {
          return errorResponse("Secret value exceeds 128 KB limit.", 400);
        }

        const ctx = await getWorkspaceContext(env, ownerId, wsId);
        const backendType = await resolveScopeBackendType(
          ownerId,
          wsId,
          ctx.ws.workspace_host,
          ctx.accessToken,
          scopeName
        );
        if (!backendType) return errorResponse(`Scope "${scopeName}" not found.`, 404);
        if (backendType !== "DATABRICKS") {
          return errorResponse("BAD_REQUEST: Externally backed scopes cannot be updated from Databricks.", 400);
        }

        await databricksFetch(ctx.ws.workspace_host, "/api/2.0/secrets/put", ctx.accessToken, "POST", {
          scope: scopeName,
          key,
          ...(hasString ? { string_value: body.string_value } : { bytes_value: body.bytes_value }),
        });
        return jsonResponse({});
      }

      // GET/DELETE /api/workspaces/:wsId/scopes/:scope/secrets/:key
      const secretItemMatch = path.match(/^\/api\/workspaces\/([^/]+)\/scopes\/([^/]+)\/secrets\/([^/]+)$/);
      if (secretItemMatch && method === "GET") {
        if (isRateLimited(`reveal:${ownerId}`, 60, 60_000)) {
          return errorResponse("Too many secret reveal requests. Please wait a moment.", 429);
        }
        const wsId = decodeURIComponent(secretItemMatch[1]);
        const scopeName = decodeURIComponent(secretItemMatch[2]);
        const key = decodeURIComponent(secretItemMatch[3]);
        if (!isValidUuid(wsId) || !isValidIdentifier(scopeName) || !isValidIdentifier(key)) {
          return errorResponse("Invalid workspace, scope, or key name.", 400);
        }

        const ctx = await getWorkspaceContext(env, ownerId, wsId);
        const backendType = await resolveScopeBackendType(
          ownerId,
          wsId,
          ctx.ws.workspace_host,
          ctx.accessToken,
          scopeName
        );
        if (!backendType) return errorResponse(`Scope "${scopeName}" not found.`, 404);
        if (backendType !== "DATABRICKS") {
          return errorResponse("BAD_REQUEST: Externally backed scopes cannot be viewed here.", 400);
        }

        const res = await databricksFetch<{ key: string; value: string }>(
          ctx.ws.workspace_host,
          `/api/2.0/secrets/get?scope=${encodeURIComponent(scopeName)}&key=${encodeURIComponent(key)}`,
          ctx.accessToken,
          "GET"
        );
        return jsonResponse(res);
      }

      if (secretItemMatch && method === "DELETE") {
        const wsId = decodeURIComponent(secretItemMatch[1]);
        const scopeName = decodeURIComponent(secretItemMatch[2]);
        const key = decodeURIComponent(secretItemMatch[3]);
        if (!isValidUuid(wsId) || !isValidIdentifier(scopeName) || !isValidIdentifier(key)) {
          return errorResponse("Invalid workspace, scope, or key name.", 400);
        }

        const ctx = await getWorkspaceContext(env, ownerId, wsId);
        const backendType = await resolveScopeBackendType(
          ownerId,
          wsId,
          ctx.ws.workspace_host,
          ctx.accessToken,
          scopeName
        );
        if (!backendType) return errorResponse(`Scope "${scopeName}" not found.`, 404);
        if (backendType !== "DATABRICKS") {
          return errorResponse("BAD_REQUEST: Externally backed scopes cannot be modified here.", 400);
        }

        await databricksFetch(ctx.ws.workspace_host, "/api/2.0/secrets/delete", ctx.accessToken, "POST", {
          scope: scopeName,
          key,
        });
        return jsonResponse({});
      }

      // GET/PUT/DELETE /api/workspaces/:wsId/scopes/:scope/acls
      const aclsMatch = path.match(/^\/api\/workspaces\/([^/]+)\/scopes\/([^/]+)\/acls$/);
      if (aclsMatch && method === "GET") {
        const wsId = decodeURIComponent(aclsMatch[1]);
        const scopeName = decodeURIComponent(aclsMatch[2]);
        if (!isValidUuid(wsId) || !isValidIdentifier(scopeName)) {
          return errorResponse("Invalid workspace or scope name.", 400);
        }

        const ctx = await getWorkspaceContext(env, ownerId, wsId);
        const res = await databricksFetch<{ items?: Array<{ principal: string; permission: string }> }>(
          ctx.ws.workspace_host,
          `/api/2.0/secrets/acls/list?scope=${encodeURIComponent(scopeName)}`,
          ctx.accessToken,
          "GET"
        );
        return jsonResponse({ items: res.items || [] });
      }

      if (aclsMatch && method === "PUT") {
        const wsId = decodeURIComponent(aclsMatch[1]);
        const scopeName = decodeURIComponent(aclsMatch[2]);
        if (!isValidUuid(wsId) || !isValidIdentifier(scopeName)) {
          return errorResponse("Invalid workspace or scope name.", 400);
        }

        const body = await readJsonBody<{ principal?: string; permission?: string }>(request);
        const principal = (body.principal || "").trim();
        const permission = (body.permission || "").trim();
        if (
          !principal ||
          principal.length > 256 ||
          /[\r\n\0]/.test(principal) ||
          !["READ", "WRITE", "MANAGE"].includes(permission)
        ) {
          return errorResponse("Valid principal and permission (READ, WRITE, MANAGE) are required.", 400);
        }

        const ctx = await getWorkspaceContext(env, ownerId, wsId);
        await databricksFetch(ctx.ws.workspace_host, "/api/2.0/secrets/acls/put", ctx.accessToken, "POST", {
          scope: scopeName,
          principal,
          permission,
        });
        return jsonResponse({});
      }

      if (aclsMatch && method === "DELETE") {
        const wsId = decodeURIComponent(aclsMatch[1]);
        const scopeName = decodeURIComponent(aclsMatch[2]);
        if (!isValidUuid(wsId) || !isValidIdentifier(scopeName)) {
          return errorResponse("Invalid workspace or scope name.", 400);
        }

        const body = await readJsonBody<{ principal?: string }>(request);
        const principal = (body.principal || "").trim();
        if (!principal || principal.length > 256 || /[\r\n\0]/.test(principal)) {
          return errorResponse("Valid principal is required.", 400);
        }

        const ctx = await getWorkspaceContext(env, ownerId, wsId);
        await databricksFetch(ctx.ws.workspace_host, "/api/2.0/secrets/acls/delete", ctx.accessToken, "POST", {
          scope: scopeName,
          principal,
        });
        return jsonResponse({});
      }

      return errorResponse("Route not found.", 404);
    } catch (err) {
      if (err instanceof DatabricksApiError) {
        return errorResponse(err.userMessage, err.status >= 400 && err.status < 600 ? err.status : 502);
      }
      if (err instanceof HostValidationError || err instanceof InvalidJsonBodyError) {
        return errorResponse(err.reason, 400);
      }
      return errorResponse("Internal server error.", 500);
    }
  },
};
