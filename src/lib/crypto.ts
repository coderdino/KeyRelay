import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import bcrypt from "bcryptjs";

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

export const MASTER_KEY_PREFIX = "kr_";

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function generateMasterKey(): string {
  return MASTER_KEY_PREFIX + randomToken(32);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

// bcrypt hashes come from accounts imported from the legacy Express app.
export const isLegacyPasswordHash = (stored: string) => /^\$2[aby]\$/.test(stored);

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  // bcrypt ignores bytes past 72; the legacy app never allowed longer passwords.
  if (isLegacyPasswordHash(stored)) return Buffer.byteLength(password) <= 72 && bcrypt.compare(password, stored);
  const [scheme, saltB64, hashB64] = stored.split("$");
  if (scheme !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scryptAsync(password, Buffer.from(saltB64, "base64"), expected.length);
  return timingSafeEqual(actual, expected);
}

function encryptionKey(): Buffer {
  const raw = process.env.KEYRELAY_ENCRYPTION_KEY;
  if (!raw) throw new Error("KEYRELAY_ENCRYPTION_KEY is not set (32 random bytes, base64).");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("KEYRELAY_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  return key;
}

// Vault values are encrypted at rest with AES-256-GCM. The AAD binds each
// ciphertext to its owner and name so rows can't be swapped between users.
export function encryptSecret(plaintext: string, aad: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(aad));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), ciphertext].map((p) =>
    typeof p === "string" ? p : p.toString("base64"),
  ).join(":");
}

export function decryptSecret(stored: string, aad: string): string {
  const [version, ivB64, tagB64, ctB64] = stored.split(":");
  if (version !== "v1") throw new Error("Unsupported ciphertext version");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivB64, "base64"));
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(ctB64, "base64")),
    decipher.final(),
  ]).toString("utf8");
}
