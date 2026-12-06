import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "../src/crypto/envelope";
import { signSessionToken, verifyCsrfAndOrigin, verifySessionToken } from "../src/security/session";
import { validateWorkspaceHost } from "../src/security/ssrf";

const TEST_KEK = btoa("0123456789abcdef0123456789abcdef");
const TEST_SIGN_KEY = "unit_test_signing_secret_longer_than_24_chars";

describe("AES-256-GCM envelope encryption", () => {
  it("encrypts and decrypts with matching AAD", async () => {
    const aad = "owner-1:sp-1:v1";
    const encrypted = await encryptSecret("dose_super_secret_value", TEST_KEK, aad);
    expect(encrypted.ciphertextBase64).not.toContain("dose_super_secret_value");

    const plain = await decryptSecret(encrypted.ciphertextBase64, encrypted.ivBase64, TEST_KEK, aad);
    expect(plain).toBe("dose_super_secret_value");
  });

  it("rejects decryption when AAD owner context is tampered", async () => {
    const encrypted = await encryptSecret("dose_secret", TEST_KEK, "owner-1:sp-1:v1");
    await expect(
      decryptSecret(encrypted.ciphertextBase64, encrypted.ivBase64, TEST_KEK, "owner-2:sp-1:v1")
    ).rejects.toThrow();
  });
});

describe("SSRF workspace host validation", () => {
  it("accepts Azure, AWS, and GCP Databricks hosts", () => {
    expect(validateWorkspaceHost("https://adb-12345.7.azuredatabricks.net").cloud).toBe("Azure");
    expect(validateWorkspaceHost("https://dbc-abc123.cloud.databricks.com").cloud).toBe("AWS");
    expect(validateWorkspaceHost("https://12345.2.gcp.databricks.com").cloud).toBe("GCP");
  });

  it("blocks HTTP, localhost, IP literals, userinfo, and non-Databricks domains", () => {
    expect(() => validateWorkspaceHost("http://adb-12345.7.azuredatabricks.net")).toThrow();
    expect(() => validateWorkspaceHost("https://localhost/")).toThrow();
    expect(() => validateWorkspaceHost("https://169.254.169.254/")).toThrow();
    expect(() => validateWorkspaceHost("https://user:pass@adb-12345.7.azuredatabricks.net")).toThrow();
    expect(() => validateWorkspaceHost("https://evil.example.com")).toThrow();
  });
});

describe("Session signing and CSRF verification", () => {
  it("signs and verifies session JWTs", async () => {
    const token = await signSessionToken("owner-123", TEST_SIGN_KEY);
    const claims = await verifySessionToken(token, TEST_SIGN_KEY);
    expect(claims?.sub).toBe("owner-123");
  });

  it("blocks POST without CSRF header or allowed Origin", () => {
    const reqMissingHeader = new Request("https://dbx-secret-console.pages.dev/api/connections", {
      method: "POST",
      headers: { Origin: "https://dbx-secret-console.pages.dev" },
    });
    expect(verifyCsrfAndOrigin(reqMissingHeader, "https://dbx-secret-console.pages.dev")).toBe(false);

    const reqValid = new Request("https://dbx-secret-console.pages.dev/api/connections", {
      method: "POST",
      headers: {
        Origin: "https://dbx-secret-console.pages.dev",
        "X-Requested-With": "dbx-secret-console",
      },
    });
    expect(verifyCsrfAndOrigin(reqValid, "https://dbx-secret-console.pages.dev")).toBe(true);
  });
});
