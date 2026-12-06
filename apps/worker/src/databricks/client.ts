export class DatabricksApiError extends Error {
  status: number;
  errorCode: string;
  userMessage: string;

  constructor(status: number, errorCode: string, userMessage: string) {
    super(userMessage);
    this.status = status;
    this.errorCode = errorCode;
    this.userMessage = userMessage;
  }
}

export async function databricksFetch<T>(
  workspaceHost: string,
  path: string,
  accessToken: string,
  method: "GET" | "POST" = "GET",
  body?: unknown
): Promise<T> {
  const resp = await fetch(`${workspaceHost}${path}`, {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const text = await resp.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
  }

  if (!resp.ok) {
    const code = typeof parsed.error_code === "string" ? parsed.error_code : `HTTP_${resp.status}`;
    const msg =
      typeof parsed.message === "string"
        ? parsed.message
        : `Databricks API request failed (${code}).`;
    throw new DatabricksApiError(resp.status, code, `${code}: ${msg}`);
  }

  return parsed as T;
}

export async function fetchLiveAccountInfo(
  workspaceHost: string,
  clientId: string,
  accessToken: string,
  tokenExpiresAtMs: number
) {
  let displayName = "Service Principal";
  let identityType = "ServicePrincipal";
  let active = true;
  let workspaceOrgId = "Live Workspace";
  let roles: string[] = ["workspace-access"];

  try {
    const me = await databricksFetch<{
      displayName?: string;
      userName?: string;
      id?: string;
      active?: boolean;
      roles?: Array<{ value?: string }>;
      groups?: Array<{ display?: string }>;
    }>(workspaceHost, "/api/2.0/preview/scim/v2/Me", accessToken, "GET");

    if (me.displayName) displayName = me.displayName;
    else if (me.userName) displayName = me.userName;
    if (typeof me.active === "boolean") active = me.active;
    if (Array.isArray(me.roles) && me.roles.length > 0) {
      roles = me.roles.map((r) => r.value || "").filter(Boolean);
    } else if (Array.isArray(me.groups) && me.groups.length > 0) {
      roles = me.groups.slice(0, 4).map((g) => g.display || "").filter(Boolean);
    }
  } catch {
    // Graceful fallback if workspace restricts SCIM /Me on the Service Principal
  }

  const hostPrefix = new URL(workspaceHost).hostname.split(".")[0];
  if (hostPrefix.startsWith("adb-")) {
    workspaceOrgId = hostPrefix.slice(4);
  } else {
    workspaceOrgId = hostPrefix;
  }

  return {
    displayName,
    applicationId: clientId,
    identityType,
    active,
    workspaceOrgId,
    workspaceHost,
    roles,
    tokenExpiresAt: tokenExpiresAtMs,
  };
}
