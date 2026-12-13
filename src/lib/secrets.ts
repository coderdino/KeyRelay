import { db } from "./db";
import { decryptSecret, encryptSecret } from "./crypto";
import { HttpError } from "./http";

const aad = (userId: string, name: string) => `${userId}:${name}`;

const metaSelect = { name: true, description: true, createdAt: true, updatedAt: true } as const;

export async function listSecrets(userId: string) {
  return db.secret.findMany({ where: { userId }, select: metaSelect, orderBy: { name: "asc" } });
}

export async function getSecretValue(userId: string, name: string) {
  const secret = await db.secret.findUnique({ where: { userId_name: { userId, name } } });
  if (!secret) throw new HttpError(404, "not_found", `Secret "${name}" not found.`);
  return {
    name: secret.name,
    value: decryptSecret(secret.ciphertext, aad(userId, name)),
    description: secret.description,
    createdAt: secret.createdAt,
    updatedAt: secret.updatedAt,
  };
}

export async function upsertSecret(
  userId: string,
  name: string,
  value: string,
  description: string | null | undefined,
) {
  const ciphertext = encryptSecret(value, aad(userId, name));
  const existing = await db.secret.findUnique({
    where: { userId_name: { userId, name } },
    select: { id: true },
  });
  const secret = await db.secret.upsert({
    where: { userId_name: { userId, name } },
    create: { userId, name, ciphertext, description: description ?? null },
    update: { ciphertext, ...(description !== undefined ? { description } : {}) },
    select: metaSelect,
  });
  return { secret, created: !existing };
}

export async function deleteSecret(userId: string, name: string) {
  const { count } = await db.secret.deleteMany({ where: { userId, name } });
  if (count === 0) throw new HttpError(404, "not_found", `Secret "${name}" not found.`);
}

export async function exportSecrets(userId: string): Promise<Record<string, string>> {
  const rows = await db.secret.findMany({ where: { userId }, orderBy: { name: "asc" } });
  return Object.fromEntries(rows.map((r) => [r.name, decryptSecret(r.ciphertext, aad(userId, r.name))]));
}

// dotenv has no escape sequences except \n/\r inside double quotes and drops raw CRs,
// so pick a quoting the value survives; values that fit none are rejected, never mangled.
function dotenvQuote(name: string, value: string): string {
  if (!value.includes("\r")) {
    if (!value.includes("'")) return `'${value}'`;
    if (!value.includes("`")) return `\`${value}\``;
  }
  if (!value.includes('"') && !/\\[nr]/.test(value)) {
    return `"${value.replace(/\r/g, "\\r").replace(/\n/g, "\\n")}"`;
  }
  throw new HttpError(422, "dotenv_unrepresentable", `Secret "${name}" can't be written as dotenv; use the JSON export.`);
}

export function toDotenv(env: Record<string, string>): string {
  return Object.entries(env)
    .map(([k, v]) => `${k}=${dotenvQuote(k, v)}`)
    .join("\n") + "\n";
}
