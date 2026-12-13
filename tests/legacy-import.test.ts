import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import bcrypt from "bcryptjs";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { importLegacyVault } from "@/lib/legacy-import";
import * as login from "@/app/api/auth/login/route";
import * as secret from "@/app/api/v1/secrets/[name]/route";
import { bearer, params, request } from "./helpers";

const dir = mkdtempSync(join(tmpdir(), "kr-legacy-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const sha = (v: string) => createHash("sha256").update(v).digest("hex");

// Mirrors the legacy app's seal(): base64(iv | tag | ciphertext), AAD = JSON [owner, name].
function seal(key: Buffer, value: string, owner: number, name: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(JSON.stringify([owner, name])));
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
}

function legacyVault(key: Buffer, email: string, masterKey: string, password: string) {
  const path = join(dir, `${email}.sqlite`);
  const legacy = new DatabaseSync(path);
  legacy.exec(`
    CREATE TABLE accounts (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, master_hash TEXT NOT NULL UNIQUE);
    CREATE TABLE secrets (id INTEGER PRIMARY KEY, owner INTEGER NOT NULL, name TEXT NOT NULL, encrypted TEXT NOT NULL, note TEXT NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(owner, name));
  `);
  legacy.prepare("INSERT INTO accounts VALUES (7, ?, ?, ?)").run(email, bcrypt.hashSync(password, 4), sha(masterKey));
  legacy.prepare("INSERT INTO secrets VALUES (1, 7, 'OPENAI_API_KEY', ?, 'prod key', ?)").run(seal(key, "sk-legacy", 7, "OPENAI_API_KEY"), Date.now());
  legacy.close();
  return path;
}

describe("legacy vault import", () => {
  it("keeps passwords, master keys and secrets; re-running skips imported accounts", async () => {
    const key = randomBytes(32);
    const email = `legacy-${Date.now()}@example.com`;
    const masterKey = `kr_live_${randomBytes(32).toString("base64url")}`;
    const path = legacyVault(key, email, masterKey, "legacy-password".padEnd(72, "x"));

    expect(await importLegacyVault(path, key.toString("hex"))).toEqual({ accounts: 1, secrets: 1, skipped: [] });

    const res = await secret.GET(request("GET", "/api/v1/secrets/OPENAI_API_KEY", { headers: bearer(masterKey) }), params({ name: "OPENAI_API_KEY" }));
    expect(await res.json()).toMatchObject({ value: "sk-legacy", description: "prod key" });

    const padded = await login.POST(request("POST", "/api/auth/login", { body: { email, password: "legacy-password".padEnd(72, "x") + "extra" } }));
    expect(padded.status).toBe(401);

    const ok = await login.POST(request("POST", "/api/auth/login", { body: { email, password: "legacy-password".padEnd(72, "x") } }));
    expect(ok.status).toBe(200);
    expect((await db.user.findUniqueOrThrow({ where: { email } })).passwordHash).toMatch(/^scrypt\$/);
    const again = await login.POST(request("POST", "/api/auth/login", { body: { email, password: "legacy-password".padEnd(72, "x") } }));
    expect(again.status).toBe(200);

    expect(await importLegacyVault(path, key.toString("hex"))).toEqual({ accounts: 0, secrets: 0, skipped: [email] });
  });

  it("writes nothing when the legacy key is wrong", async () => {
    const email = `wrongkey-${Date.now()}@example.com`;
    const path = legacyVault(randomBytes(32), email, `kr_live_${randomBytes(8).toString("hex")}`, "pw-pw-pw-pw");
    await expect(importLegacyVault(path, randomBytes(32).toString("hex"))).rejects.toThrow();
    expect(await db.user.findUnique({ where: { email } })).toBeNull();
  });
});
