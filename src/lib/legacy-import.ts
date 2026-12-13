import { createDecipheriv } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { db } from "./db";
import { encryptSecret } from "./crypto";

// One-time import from the legacy Express/better-sqlite3 vault (data/keyrelay.sqlite).
// Accounts keep their password (bcrypt, rehashed to scrypt on next login) and master key
// (both apps store its SHA-256 hex). Secrets are decrypted with the legacy hex key and
// re-encrypted with KEYRELAY_ENCRYPTION_KEY. Legacy shares and sessions are not imported.

type LegacyAccount = { id: number; email: string; password_hash: string; master_hash: string };
type LegacySecret = { name: string; encrypted: string; note: string; updated_at: number };

export type ImportResult = { accounts: number; secrets: number; skipped: string[] };

function openLegacy(value: string, key: Buffer, owner: number, name: string): string {
  const bytes = Buffer.from(value, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(JSON.stringify([owner, name])));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
}

export async function importLegacyVault(dbPath: string, keyHex: string): Promise<ImportResult> {
  if (!/^[a-f0-9]{64}$/i.test(keyHex)) throw new Error("The legacy encryption key must be 64 hexadecimal characters.");
  const key = Buffer.from(keyHex, "hex");
  const legacy = new DatabaseSync(dbPath, { readOnly: true });
  const result: ImportResult = { accounts: 0, secrets: 0, skipped: [] };
  try {
    const accounts = legacy.prepare("SELECT id, email, password_hash, master_hash FROM accounts ORDER BY id").all() as LegacyAccount[];
    const secretsOf = legacy.prepare("SELECT name, encrypted, note, updated_at FROM secrets WHERE owner = ? ORDER BY name");
    for (const account of accounts) {
      const taken = await db.user.findFirst({
        where: { OR: [{ email: account.email }, { masterKeyHash: account.master_hash }] },
        select: { id: true },
      });
      if (taken) {
        result.skipped.push(account.email);
        continue;
      }
      // Decrypt everything first so a wrong key fails before anything is written.
      const secrets = (secretsOf.all(account.id) as LegacySecret[]).map((s) => ({
        ...s,
        value: openLegacy(s.encrypted, key, account.id, s.name),
      }));
      await db.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email: account.email,
            passwordHash: account.password_hash,
            masterKeyHash: account.master_hash,
            masterKeyPrefix: "kr_live_",
          },
        });
        for (const s of secrets) {
          await tx.secret.create({
            data: {
              userId: user.id,
              name: s.name,
              ciphertext: encryptSecret(s.value, `${user.id}:${s.name}`),
              description: s.note || null,
              updatedAt: new Date(s.updated_at),
            },
          });
        }
      });
      result.accounts++;
      result.secrets += secrets.length;
    }
  } finally {
    legacy.close();
  }
  return result;
}
