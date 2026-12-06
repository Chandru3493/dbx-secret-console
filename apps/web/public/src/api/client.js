/**
 * Live Cloudflare Worker BFF API Client (/api/* via Pages Function Service Binding)
 */

async function apiFetch(path, { method = "GET", body } = {}) {
  const headers = {
    Accept: "application/json",
    "X-Requested-With": "dbx-secret-console",
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const resp = await fetch(path, {
    method,
    credentials: "include",
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const text = await resp.text();
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = {};
    }
  }

  if (!resp.ok) {
    throw new Error(data.error || `Request failed (HTTP ${resp.status}).`);
  }
  return data;
}

export const api = {
  getSession() {
    return apiFetch("/api/session");
  },

  connectServicePrincipal(payload) {
    return apiFetch("/api/connections", { method: "POST", body: payload });
  },

  rotateClientSecret(clientSecret) {
    return apiFetch("/api/connections/secret", { method: "PUT", body: { clientSecret } });
  },

  disconnect() {
    return apiFetch("/api/connections/disconnect", { method: "POST" });
  },

  addWorkspaceHost(payload) {
    return apiFetch("/api/workspaces", { method: "POST", body: payload });
  },

  removeWorkspaceHost(workspaceId) {
    return apiFetch(`/api/workspaces/${encodeURIComponent(workspaceId)}`, { method: "DELETE" });
  },

  fetchLiveAccountInfo(workspaceId) {
    return apiFetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/account`);
  },

  listScopes(workspaceId) {
    return apiFetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/scopes`);
  },

  createScope(workspaceId, payload) {
    return apiFetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/scopes`, {
      method: "POST",
      body: payload,
    });
  },

  deleteScope(workspaceId, scopeName) {
    return apiFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/scopes/${encodeURIComponent(scopeName)}`,
      { method: "DELETE" }
    );
  },

  listSecrets(workspaceId, scopeName) {
    return apiFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/scopes/${encodeURIComponent(scopeName)}/secrets`
    );
  },

  getSecret(workspaceId, scopeName, key) {
    return apiFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/scopes/${encodeURIComponent(scopeName)}/secrets/${encodeURIComponent(key)}`
    );
  },

  putSecret(workspaceId, payload) {
    return apiFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/scopes/${encodeURIComponent(payload.scope)}/secrets`,
      {
        method: "PUT",
        body: {
          key: payload.key,
          ...(typeof payload.string_value === "string"
            ? { string_value: payload.string_value }
            : { bytes_value: payload.bytes_value }),
        },
      }
    );
  },

  deleteSecret(workspaceId, scopeName, key) {
    return apiFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/scopes/${encodeURIComponent(scopeName)}/secrets/${encodeURIComponent(key)}`,
      { method: "DELETE" }
    );
  },

  listAcls(workspaceId, scopeName) {
    return apiFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/scopes/${encodeURIComponent(scopeName)}/acls`
    );
  },

  putAcl(workspaceId, payload) {
    return apiFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/scopes/${encodeURIComponent(payload.scope)}/acls`,
      {
        method: "PUT",
        body: {
          principal: payload.principal,
          permission: payload.permission,
        },
      }
    );
  },

  deleteAcl(workspaceId, payload) {
    return apiFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/scopes/${encodeURIComponent(payload.scope)}/acls`,
      {
        method: "DELETE",
        body: { principal: payload.principal },
      }
    );
  },
};
