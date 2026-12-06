/**
 * Input & Databricks API Constraint Validators
 */

const SCOPE_KEY_REGEX = /^[a-zA-Z0-9._-]{1,128}$/;
const UUID_OR_ID_REGEX = /^[a-zA-Z0-9._:-]{6,128}$/;
export const MAX_SECRET_BYTES = 128 * 1024; // 128 KB per Databricks docs
export const MAX_SECRETS_PER_SCOPE = 1000;

const RESERVED_SCOPE_NAMES = new Set(["databricks", "dbfs", "__internal"]);

export function validateScopeName(name) {
  const trimmed = (name || "").trim();
  if (!trimmed) return "Scope name is required.";
  if (!SCOPE_KEY_REGEX.test(trimmed) || trimmed === "." || trimmed === "..") {
    return "Scope name must be 1 to 128 characters using letters, numbers, '-', '_', or '.'.";
  }
  if (RESERVED_SCOPE_NAMES.has(trimmed.toLowerCase())) {
    return "This scope name is reserved for Databricks internal use.";
  }
  return null;
}

export function validateSecretKey(key) {
  const trimmed = (key || "").trim();
  if (!trimmed) return "Secret key is required.";
  if (!SCOPE_KEY_REGEX.test(trimmed) || trimmed === "." || trimmed === "..") {
    return "Key must be 1 to 128 characters using letters, numbers, '-', '_', or '.'.";
  }
  return null;
}

export function validateClientId(clientId) {
  const trimmed = (clientId || "").trim();
  if (!trimmed) return "Service Principal Client ID is required.";
  if (!UUID_OR_ID_REGEX.test(trimmed)) {
    return "Enter a valid Databricks Service Principal Client ID / Application UUID.";
  }
  return null;
}

export function validateClientSecret(secret) {
  if (!secret || !secret.trim()) {
    return "Service Principal Client Secret is required.";
  }
  if (secret.trim().length < 8) {
    return "Client Secret appears too short.";
  }
  return null;
}

/**
 * Strict SSRF-safe Workspace Host validation.
 * Rejects non-HTTPS, IP literals, localhost, private hostnames, ports != 443, and userinfo.
 */
export function validateWorkspaceHost(rawInput) {
  const trimmed = (rawInput || "").trim();
  if (!trimmed) return { valid: false, error: "Workspace host URL is required." };

  const normalizedInput = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed;
  try {
    parsed = new URL(normalizedInput);
  } catch {
    return { valid: false, error: "Enter a valid workspace URL (e.g. https://adb-123.7.azuredatabricks.net)." };
  }

  if (parsed.protocol !== "https:") {
    return { valid: false, error: "Only HTTPS Databricks workspace hosts are allowed." };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, error: "Credentials must not be embedded inside the host URL." };
  }
  if (parsed.port && parsed.port !== "443") {
    return { valid: false, error: "Custom ports are blocked for security; only HTTPS (443) is permitted." };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    host.includes(":")
  ) {
    return { valid: false, error: "Localhost, IP literals, and private internal hosts are blocked." };
  }

  if (!host.includes(".")) {
    return { valid: false, error: "Enter a fully qualified Databricks workspace hostname." };
  }

  const cloud = detectCloudFromHost(host);
  return {
    valid: true,
    normalizedHost: `https://${host}`,
    hostname: host,
    cloud,
  };
}

export function detectCloudFromHost(hostname) {
  const h = (hostname || "").toLowerCase();
  if (h.endsWith(".azuredatabricks.net")) return "Azure";
  if (h.endsWith(".gcp.databricks.com")) return "GCP";
  if (h.endsWith(".cloud.databricks.com") || h.endsWith(".databricks.us") || h.endsWith(".databricks.mil")) {
    return "AWS";
  }
  return "Custom";
}

export function validateAzureKeyVault(resourceId, dnsName) {
  const res = (resourceId || "").trim();
  const dns = (dnsName || "").trim();
  if (!res || !res.startsWith("/subscriptions/")) {
    return "Resource ID must look like /subscriptions/<sub-id>/resourceGroups/<rg>/providers/Microsoft.KeyVault/vaults/<name>.";
  }
  try {
    const url = new URL(dns);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".vault.azure.net")) {
      return "DNS Name must be an HTTPS Azure Key Vault URL (https://<vault>.vault.azure.net/).";
    }
  } catch {
    return "Enter a valid Azure Key Vault DNS URL.";
  }
  return null;
}

export function getUtf8ByteLength(str) {
  return new TextEncoder().encode(str || "").length;
}

export function validateSecretValue(value, mode = "string") {
  if (value === undefined || value === null || value === "") {
    return "Secret value cannot be empty.";
  }
  if (mode === "bytes") {
    const cleaned = value.replace(/\s+/g, "");
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned) || cleaned.length % 4 !== 0) {
      return "Base64 bytes_value must be valid Base64.";
    }
    const approxBytes = Math.floor((cleaned.length * 3) / 4);
    if (approxBytes > MAX_SECRET_BYTES) {
      return `Secret value exceeds the 128 KB (${MAX_SECRET_BYTES.toLocaleString()} bytes) limit.`;
    }
    return null;
  }
  const bytes = getUtf8ByteLength(value);
  if (bytes > MAX_SECRET_BYTES) {
    return `Secret value (${bytes.toLocaleString()} bytes) exceeds the 128 KB limit.`;
  }
  return null;
}
