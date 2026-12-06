const REDACT_PATTERNS = [
  /Bearer\s+[A-Za-z0-9._-]+/gi,
  /Basic\s+[A-Za-z0-9+/=]+/gi,
  /dose[a-zA-Z0-9_-]{8,}/g,
  /dapi[a-f0-9]{16,}/gi,
  /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
];

export function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || "Unexpected error");
  let clean = raw;
  for (const pat of REDACT_PATTERNS) {
    clean = clean.replace(pat, "[REDACTED]");
  }
  return clean.slice(0, 400);
}
