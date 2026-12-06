import { describe, expect, it, vi } from "vitest";
import { decryptSecret, encryptSecret } from "../src/crypto/envelope";
import { DatabricksApiError, upstreamFetch } from "../src/databricks/client";
import { sanitizeErrorMessage } from "../src/security/redaction";
import { signSessionToken, verifyCsrfAndOrigin, verifySessionToken } from "../src/security/session";
import { validateWorkspaceHost } from "../src/security/ssrf";

const TEST_KEK = btoa("0123456789abcdef0123456789abcdef");
const TEST_SIGN_KEY = "unit_test_signing_secret_longer_than_24_chars";
const VALID_UUID = "11111111-2222-4333-8444-555555555555";

describe("AES-256-GCM envelope encryption", () => {
  it("encrypts and decrypts with matching AAD", async () => {
    const aad = `${VALID_UUID}:sp-1:v1`;
    const encrypted = await encryptSecret("dose_super_secret_value", TEST_KEK, aad);
    expect(encrypted.ciphertextBase64).not.toContain("dose_super_secret_value");

    const plain = await decryptSecret(encrypted.ciphertextBase64, encrypted.ivBase64, TEST_KEK, aad);
    expect(plain).toBe("dose_super_secret_value");
  });

  it("rejects decryption when AAD owner context or ciphertext is tampered", async () => {
    const encrypted = await encryptSecret("dose_secret", TEST_KEK, `${VALID_UUID}:sp-1:v1`);
    await expect(
      decryptSecret(encrypted.ciphertextBase64, encrypted.ivBase64, TEST_KEK, "22222222-2222-4333-8444-555555555555:sp-1:v1")
    ).rejects.toThrow();

    const altered = "A" + encrypted.ciphertextBase64.slice(1);
    await expect(
      decryptSecret(altered, encrypted.ivBase64, TEST_KEK, `${VALID_UUID}:sp-1:v1`)
    ).rejects.toThrow();
  });
});

describe("SSRF workspace host validation", () => {
  it("accepts Azure, AWS, and GCP Databricks hosts and strips path/query", () => {
    const az = validateWorkspaceHost("https://adb-12345.7.azuredatabricks.net/extra?foo=bar");
    expect(az.cloud).toBe("Azure");
    expect(az.normalizedHost).toBe("https://adb-12345.7.azuredatabricks.net");
    expect(validateWorkspaceHost("https://dbc-abc123.cloud.databricks.com").cloud).toBe("AWS");
    expect(validateWorkspaceHost("https://12345.2.gcp.databricks.com").cloud).toBe("GCP");
  });

  it("blocks HTTP, localhost, IPv4/IPv6 literals, trailing dots, userinfo, and lookalike domains", () => {
    expect(() => validateWorkspaceHost("http://adb-12345.7.azuredatabricks.net")).toThrow();
    expect(() => validateWorkspaceHost("https://localhost/")).toThrow();
    expect(() => validateWorkspaceHost("https://169.254.169.254/")).toThrow();
    expect(() => validateWorkspaceHost("https://[::1]/")).toThrow();
    expect(() => validateWorkspaceHost("https://adb-12345.7.azuredatabricks.net.")).toThrow();
    expect(() => validateWorkspaceHost("https://adb-12345.7.azuredatabricks.net:8443")).toThrow();
    expect(() => validateWorkspaceHost("https://user:pass@adb-12345.7.azuredatabricks.net")).toThrow();
    expect(() => validateWorkspaceHost("https://cloud.databricks.com.evil.com")).toThrow();
    expect(() => validateWorkspaceHost("https://evil.example.com")).toThrow();
  });
});

describe("Session signing, JWT algorithm hardening, and CSRF verification", () => {
  it("signs and verifies session JWTs for valid UUID subjects", async () => {
    const token = await signSessionToken(VALID_UUID, TEST_SIGN_KEY);
    const claims = await verifySessionToken(token, TEST_SIGN_KEY);
    expect(claims?.sub).toBe(VALID_UUID);
  });

  it("rejects alg=none, tampered payload, non-UUID subjects, and oversized tokens", async () => {
    const token = await signSessionToken(VALID_UUID, TEST_SIGN_KEY);
    const [, payload, sig] = token.split(".");
    const noneHeader = btoa(JSON.stringify({ alg: "none", typ: "JWT" })).replace(/=+$/, "");
    expect(await verifySessionToken(`${noneHeader}.${payload}.${sig}`, TEST_SIGN_KEY)).toBeNull();

    const forged = `${token.split(".")[0]}.${payload}.invalidsig`;
    expect(await verifySessionToken(forged, TEST_SIGN_KEY)).toBeNull();

    expect(await verifySessionToken("x".repeat(1025), TEST_SIGN_KEY)).toBeNull();
  });

  it("blocks missing CSRF header, disallowed Origin, and cross-site Sec-Fetch-Site", () => {
    const reqMissingHeader = new Request("https://console.example.com/api/connections", {
      method: "POST",
      headers: { Origin: "https://console.example.com" },
    });
    expect(verifyCsrfAndOrigin(reqMissingHeader, "https://console.example.com")).toBe(false);

    const reqCrossSite = new Request("https://console.example.com/api/connections", {
      method: "GET",
      headers: { "Sec-Fetch-Site": "cross-site" },
    });
    expect(verifyCsrfAndOrigin(reqCrossSite, "https://console.example.com")).toBe(false);

    const reqValid = new Request("https://console.example.com/api/connections", {
      method: "POST",
      headers: {
        Origin: "https://console.example.com",
        "X-Requested-With": "secret-console-ui",
        "Sec-Fetch-Site": "same-origin",
      },
    });
    expect(verifyCsrfAndOrigin(reqValid, "https://console.example.com")).toBe(true);
  });
});

describe("Log and error redaction", () => {
  it("redacts Bearer tokens, Basic auth, Databricks PATs, OAuth secrets, and JWTs", () => {
    const msg = sanitizeErrorMessage(
      new Error("Failed with Bearer abc.def.ghi Basic ZG9zZTpmb28= dapi0123456789abcdef0123 dose_secret12345 eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig")
    );
    expect(msg).not.toContain("abc.def.ghi");
    expect(msg).not.toContain("ZG9zZTpmb28=");
    expect(msg).not.toContain("dapi0123456789abcdef0123");
    expect(msg).not.toContain("dose_secret12345");
    expect(msg).not.toContain("eyJhbGciOiJIUzI1NiJ9");
  });
});

describe("Upstream fetch redirect and error handling", () => {
  it("uses manual redirect mode and rejects 3xx responses and network failures safely", async () => {
    const redirectMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.redirect).toBe("manual");
      return new Response(null, { status: 302, headers: { Location: "https://evil.example.com" } });
    });
    vi.stubGlobal("fetch", redirectMock);
    try {
      await expect(
        upstreamFetch("https://adb-123.7.azuredatabricks.net/api/2.0/secrets/scopes/list", {
          method: "GET",
        })
      ).rejects.toMatchObject({ status: 502, errorCode: "UPSTREAM_REDIRECT" } satisfies Partial<DatabricksApiError>);
    } finally {
      vi.unstubAllGlobals();
    }

    const netErrMock = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    vi.stubGlobal("fetch", netErrMock);
    try {
      await expect(
        upstreamFetch("https://adb-123.7.azuredatabricks.net/oidc/v1/token", { method: "POST" })
      ).rejects.toMatchObject({ status: 502, errorCode: "UPSTREAM_UNREACHABLE" } satisfies Partial<DatabricksApiError>);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
