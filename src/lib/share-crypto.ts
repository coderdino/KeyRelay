import { fromBase64Url, toBase64Url } from "./base64url";

// Shared by the browser and the server: share payloads are AES-256-GCM encrypted
// with a one-off key that only ever lives in the share link's #fragment.

export type SharePayload = { ciphertext: string; iv: string };

async function importKey(raw: Uint8Array<ArrayBuffer>, usage: KeyUsage) {
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, [usage]);
}

// Proof of the fragment key for the reveal request: a hash of the key, so the server
// can refuse reveals from someone who only knows the share URL path.
export async function shareVerifier(key: string): Promise<string> {
  const prefix = new TextEncoder().encode("keyrelay-share-verifier:");
  const raw = fromBase64Url(key);
  const input = new Uint8Array(prefix.length + raw.length);
  input.set(prefix);
  input.set(raw, prefix.length);
  return toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", input)));
}

export async function encryptForShare(
  plaintext: string,
): Promise<SharePayload & { key: string; verifier: string }> {
  const rawKey = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await importKey(rawKey, "encrypt");
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plaintext),
  );
  const encodedKey = toBase64Url(rawKey);
  return {
    ciphertext: toBase64Url(new Uint8Array(ciphertext)),
    iv: toBase64Url(iv),
    key: encodedKey,
    verifier: await shareVerifier(encodedKey),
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
