const DEFAULT_DATABRICKS_SUFFIXES = [
  ".azuredatabricks.net",
  ".cloud.databricks.com",
  ".gcp.databricks.com",
  ".databricks.us",
  ".databricks.mil",
];

export class HostValidationError extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(reason);
    this.reason = reason;
  }
}

export interface HostValidationResult {
  normalizedHost: string;
  hostname: string;
  cloud: "Azure" | "AWS" | "GCP" | "Custom";
}

function isIpLiteral(hostname: string): boolean {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return true;
  if (hostname.includes(":") || hostname.startsWith("[")) return true;
  return false;
}

export function detectCloud(hostname: string): "Azure" | "AWS" | "GCP" | "Custom" {
  const h = hostname.toLowerCase();
  if (h.endsWith(".azuredatabricks.net")) return "Azure";
  if (h.endsWith(".gcp.databricks.com")) return "GCP";
  if (h.endsWith(".cloud.databricks.com") || h.endsWith(".databricks.us") || h.endsWith(".databricks.mil")) {
    return "AWS";
  }
  return "Custom";
}

export function validateWorkspaceHost(
  rawInput: string,
  customSuffixesCsv = ""
): HostValidationResult {
  const trimmed = (rawInput || "").trim();
  if (!trimmed) {
    throw new HostValidationError("Workspace host URL is required.");
  }

  const normalizedInput = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(normalizedInput);
  } catch {
    throw new HostValidationError("Invalid workspace host URL.");
  }

  if (parsed.protocol !== "https:") {
    throw new HostValidationError("Only HTTPS Databricks workspace hosts are allowed.");
  }
  if (parsed.username || parsed.password) {
    throw new HostValidationError("Credentials must not be embedded in the workspace host URL.");
  }
  if (parsed.port && parsed.port !== "443") {
    throw new HostValidationError("Custom ports are blocked; only standard HTTPS (443) is permitted.");
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname.endsWith(".") ||
    !/^[a-z0-9.-]+$/.test(hostname) ||
    hostname === "localhost" ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    isIpLiteral(hostname)
  ) {
    throw new HostValidationError("Localhost, IP literals, non-ASCII, and private hosts are blocked.");
  }

  const customSuffixes = customSuffixesCsv
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .map((s) => (s.startsWith(".") ? s : `.${s}`));

  const allowedSuffixes = [...DEFAULT_DATABRICKS_SUFFIXES, ...customSuffixes];
  const matchesSuffix = allowedSuffixes.some(
    (suffix) => hostname.endsWith(suffix) && hostname.length > suffix.length
  );

  if (!matchesSuffix) {
    throw new HostValidationError(
      "Host must be an official Databricks workspace domain (*.azuredatabricks.net, *.cloud.databricks.com, *.gcp.databricks.com)."
    );
  }

  return {
    normalizedHost: `https://${hostname}`,
    hostname,
    cloud: detectCloud(hostname),
  };
}
