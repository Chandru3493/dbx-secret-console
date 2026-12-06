const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

async function importAesKey(base64Key: string, usage: KeyUsage[]): Promise<CryptoKey> {
  const raw = base64ToBytes(base64Key.trim());
  if (raw.byteLength !== 32) {
    throw new Error("ENCRYPTION_KEY must decode to exactly 32 bytes (256-bit AES-GCM key).");
  }
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, usage);
}

export async function encryptSecret(
  plaintext: string,
  base64Key: string,
  aadContext: string
): Promise<{ ciphertextBase64: string; ivBase64: string }> {
  const key = await importAesKey(base64Key, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const aad = textEncoder.encode(aadContext);
  const data = textEncoder.encode(plaintext);

  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad },
    key,
    data
  );

  return {
    ciphertextBase64: bytesToBase64(new Uint8Array(encrypted)),
    ivBase64: bytesToBase64(iv),
  };
}

export async function decryptSecret(
  ciphertextBase64: string,
  ivBase64: string,
  base64Key: string,
  aadContext: string
): Promise<string> {
  const key = await importAesKey(base64Key, ["decrypt"]);
  const iv = base64ToBytes(ivBase64);
  const ciphertext = base64ToBytes(ciphertextBase64);
  const aad = textEncoder.encode(aadContext);

  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: aad },
    key,
    ciphertext
  );

  return textDecoder.decode(decrypted);
}
