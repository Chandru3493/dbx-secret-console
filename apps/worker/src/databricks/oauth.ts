import { DatabricksApiError } from "./client";

interface CachedToken {
  accessToken: string;
  expiresAtMs: number;
}

// Ephemeral per-isolate cache only; never written to D1 or logs.
const tokenCache = new Map<string, CachedToken>();

function encodeBasicAuth(clientId: string, clientSecret: string): string {
  const bytes = new TextEncoder().encode(`${clientId}:${clientSecret}`);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export function seedWorkspaceAccessToken(cacheKey: string, entry: CachedToken): void {
  tokenCache.set(cacheKey, entry);
}

export function invalidateOwnerTokens(ownerId: string): void {
  const prefix = `${ownerId}:`;
  for (const key of tokenCache.keys()) {
    if (key.startsWith(prefix)) {
      tokenCache.delete(key);
    }
  }
}

export async function getWorkspaceAccessToken(
  workspaceHost: string,
  clientId: string,
  clientSecret: string,
  cacheKey?: string
): Promise<{ accessToken: string; expiresAtMs: number }> {
  const now = Date.now();
  if (cacheKey) {
    const cached = tokenCache.get(cacheKey);
    if (cached && cached.expiresAtMs - now > 60_000) {
      return cached;
    }
  }

  const resp = await fetch(`${workspaceHost}/oidc/v1/token`, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
    headers: {
      Authorization: `Basic ${encodeBasicAuth(clientId, clientSecret)}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: "grant_type=client_credentials&scope=all-apis",
  });

  if (!resp.ok) {
    let reason = `OAuth authentication failed (HTTP ${resp.status}).`;
    try {
      const errBody = (await resp.json()) as { error?: string; error_description?: string };
      if (errBody.error_description) {
        reason = `Databricks OAuth error: ${errBody.error_description}`;
      } else if (errBody.error) {
        reason = `Databricks OAuth error: ${errBody.error}`;
      }
    } catch {
      // ignore non-JSON body
    }
    throw new DatabricksApiError(resp.status, "OAUTH_ERROR", reason);
  }

  const data = (await resp.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new DatabricksApiError(502, "OAUTH_ERROR", "Databricks OIDC endpoint did not return an access token.");
  }

  const ttlMs = Math.max(120, Number(data.expires_in) || 3600) * 1000;
  const entry: CachedToken = {
    accessToken: data.access_token,
    expiresAtMs: now + ttlMs,
  };

  if (cacheKey) {
    tokenCache.set(cacheKey, entry);
  }
  return entry;
}
