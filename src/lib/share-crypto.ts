import { fromBase64Url, toBase64Url } from "./base64url";

// Shared by the browser and the server: share payloads are AES-256-GCM encrypted
// with a one-off key that only ever lives in the share link's #fragment.

export type SharePayload = { ciphertext: string; iv: string };

async function importKey(raw: Uint8Array<ArrayBuffer>, usage: KeyUsage) {
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, [usage]);
}

export async function encryptForShare(
  plaintext: string,
): Promise<SharePayload & { key: string }> {
  const rawKey = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await importKey(rawKey, "encrypt");
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plaintext),
  );
  return {
    ciphertext: toBase64Url(new Uint8Array(ciphertext)),
    iv: toBase64Url(iv),
    key: toBase64Url(rawKey),
  };
}

export async function decryptShare(payload: SharePayload, key: string): Promise<string> {
  const cryptoKey = await importKey(fromBase64Url(key), "decrypt");
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64Url(payload.iv) },
    cryptoKey,
    fromBase64Url(payload.ciphertext),
  );
  return new TextDecoder().decode(plaintext);
}
