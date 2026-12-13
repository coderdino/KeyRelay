import { parse as parseDotenv } from "dotenv";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { toDotenv } from "@/lib/secrets";
import { db } from "@/lib/db";
import { resetRateLimits } from "@/lib/rate-limit";
import { decryptShare, encryptForShare, shareVerifier } from "@/lib/share-crypto";
import * as signup from "@/app/api/auth/signup/route";
import * as login from "@/app/api/auth/login/route";
import * as logout from "@/app/api/auth/logout/route";
import * as me from "@/app/api/me/route";
import * as masterKeyRoute from "@/app/api/me/master-key/route";
import * as secrets from "@/app/api/v1/secrets/route";
import * as secret from "@/app/api/v1/secrets/[name]/route";
import * as env from "@/app/api/v1/env/route";
import * as shares from "@/app/api/v1/shares/route";
import * as share from "@/app/api/v1/shares/[id]/route";
import * as shareStatus from "@/app/api/shares/[id]/route";
import * as reveal from "@/app/api/shares/[id]/reveal/route";
import { bearer, params, request, sessionCookie } from "./helpers";

let counter = 0;
async function newAccount() {
  const email = `dev${++counter}-${Date.now()}@example.com`;
  const res = await signup.POST(request("POST", "/api/auth/signup", { body: { email, password: "hunter2hunter2" } }));
  expect(res.status).toBe(201);
  const { masterKey } = await res.json();
  return { email, masterKey: masterKey as string, cookie: sessionCookie(res) };
}

const putSecret = (key: string, name: string, value: string) =>
  secret.PUT(request("PUT", `/api/v1/secrets/${name}`, { headers: bearer(key), body: { value } }), params({ name }));

const revealShare = async (id: string, key: string) =>
  reveal.POST(request("POST", `/api/shares/${id}/reveal`, { body: { verifier: await shareVerifier(key) } }), params({ id }));

beforeAll(async () => {
  await db.$connect();
});

beforeEach(() => resetRateLimits());

describe("accounts", () => {
  it("signs up once per email and returns a master key", async () => {
    const { email, masterKey } = await newAccount();
    expect(masterKey).toMatch(/^kr_/);
    const dup = await signup.POST(request("POST", "/api/auth/signup", { body: { email, password: "hunter2hunter2" } }));
    expect(dup.status).toBe(409);
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    expect(user.masterKeyHash).not.toContain(masterKey);
  });

  it("logs in, reads /me and logs out", async () => {
    const { email } = await newAccount();
    const bad = await login.POST(request("POST", "/api/auth/login", { body: { email, password: "nope-nope" } }));
    expect(bad.status).toBe(401);
    const ok = await login.POST(request("POST", "/api/auth/login", { body: { email, password: "hunter2hunter2" } }));
    expect(ok.status).toBe(200);
    const cookie = sessionCookie(ok);
    const meRes = await me.GET(request("GET", "/api/me", { cookie }));
    expect((await meRes.json()).email).toBe(email);
    await logout.POST(request("POST", "/api/auth/logout", { cookie }));
    expect((await me.GET(request("GET", "/api/me", { cookie }))).status).toBe(401);
  });

  it("rotating the master key revokes the old one", async () => {
    const { masterKey, cookie } = await newAccount();
    const res = await masterKeyRoute.POST(request("POST", "/api/me/master-key", { cookie }));
    const { masterKey: next } = await res.json();
    expect((await secrets.GET(request("GET", "/api/v1/secrets", { headers: bearer(masterKey) }))).status).toBe(401);
    expect((await secrets.GET(request("GET", "/api/v1/secrets", { headers: bearer(next) }))).status).toBe(200);
  });

  it("does not allow rotating the master key with the master key itself", async () => {
    const { masterKey } = await newAccount();
    const res = await masterKeyRoute.POST(request("POST", "/api/me/master-key", { headers: bearer(masterKey) }));
    expect(res.status).toBe(403);
  });
});

describe("vault API", () => {
  it("stores, reads, lists, exports and deletes secrets with the master key", async () => {
    const { masterKey } = await newAccount();
    expect((await putSecret(masterKey, "OPENAI_API_KEY", "sk-1")).status).toBe(201);
    expect((await putSecret(masterKey, "OPENAI_API_KEY", "sk-2")).status).toBe(200);
    await putSecret(masterKey, "STRIPE_KEY", 'with "quotes"\nand newline');

    const get = await secret.GET(
      request("GET", "/api/v1/secrets/OPENAI_API_KEY", { headers: bearer(masterKey) }),
      params({ name: "OPENAI_API_KEY" }),
    );
    expect((await get.json()).value).toBe("sk-2");

    const list = await (await secrets.GET(request("GET", "/api/v1/secrets", { headers: bearer(masterKey) }))).json();
    expect(list.secrets.map((s: { name: string }) => s.name)).toEqual(["OPENAI_API_KEY", "STRIPE_KEY"]);
    expect(JSON.stringify(list)).not.toContain("sk-2");

    const json = await (await env.GET(request("GET", "/api/v1/env", { headers: bearer(masterKey) }))).json();
    expect(json).toEqual({ OPENAI_API_KEY: "sk-2", STRIPE_KEY: 'with "quotes"\nand newline' });
    const dotenv = await (await env.GET(request("GET", "/api/v1/env?format=dotenv", { headers: bearer(masterKey) }))).text();
    expect(parseDotenv(dotenv)).toEqual(json);

    const del = await secret.DELETE(
      request("DELETE", "/api/v1/secrets/OPENAI_API_KEY", { headers: bearer(masterKey) }),
      params({ name: "OPENAI_API_KEY" }),
    );
    expect(del.status).toBe(204);
    const missing = await secret.GET(
      request("GET", "/api/v1/secrets/OPENAI_API_KEY", { headers: bearer(masterKey) }),
      params({ name: "OPENAI_API_KEY" }),
    );
    expect(missing.status).toBe(404);
  });

  it("stores values encrypted at rest", async () => {
    const { masterKey, email } = await newAccount();
    await putSecret(masterKey, "PLAINTEXT_CHECK", "super-secret-value");
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    const row = await db.secret.findFirstOrThrow({ where: { userId: user.id } });
    expect(row.ciphertext).not.toContain("super-secret-value");
  });

  it("isolates users from each other", async () => {
    const a = await newAccount();
    const b = await newAccount();
    await putSecret(a.masterKey, "ONLY_A", "a");
    const res = await secret.GET(
      request("GET", "/api/v1/secrets/ONLY_A", { headers: bearer(b.masterKey) }),
      params({ name: "ONLY_A" }),
    );
    expect(res.status).toBe(404);
  });

  it("rejects missing/invalid credentials and bad names", async () => {
    expect((await secrets.GET(request("GET", "/api/v1/secrets"))).status).toBe(401);
    expect((await secrets.GET(request("GET", "/api/v1/secrets", { headers: bearer("kr_nope") }))).status).toBe(401);
    expect((await secrets.GET(request("GET", "/api/v1/secrets", { headers: { authorization: "Basic x" } }))).status).toBe(401);
    const { masterKey } = await newAccount();
    expect((await putSecret(masterKey, "1BAD NAME", "x")).status).toBe(400);
  });

  it("rejects cross-origin cookie writes but allows same-origin ones", async () => {
    const { cookie } = await newAccount();
    const evil = await secret.PUT(
      request("PUT", "/api/v1/secrets/X", { cookie, origin: "https://evil.example", body: { value: "x" } }),
      params({ name: "X" }),
    );
    expect(evil.status).toBe(403);
    const noOrigin = await secret.PUT(
      request("PUT", "/api/v1/secrets/X", { cookie, origin: null, body: { value: "x" } }),
      params({ name: "X" }),
    );
    expect(noOrigin.status).toBe(403);
    const ok = await secret.PUT(request("PUT", "/api/v1/secrets/X", { cookie, body: { value: "x" } }), params({ name: "X" }));
    expect(ok.status).toBe(201);
  });
});

describe("request hardening", () => {
  it("dotenv export round-trips tricky values or refuses them", () => {
    const env = { A: "plain", B: "it's", C: "it's `x`", D: "multi\nline", E: "back\\slash", F: "crlf\r\nkey" };
    expect(parseDotenv(toDotenv(env))).toEqual(env);
    expect(() => toDotenv({ X: `'\`"` })).toThrow(/JSON export/);
  });

  it("rejects non-JSON content types (cross-site form posts)", async () => {
    const req = request("POST", "/api/auth/login", { body: { email: "a@b.co", password: "x" }, headers: { "content-type": "text/plain" } });
    expect((await login.POST(req)).status).toBe(415);
  });

  it("rejects oversized JSON bodies", async () => {
    const res = await signup.POST(request("POST", "/api/auth/signup", { body: { email: "big@example.com", password: "x".repeat(300_000) } }));
    expect(res.status).toBe(413);
  });
});

describe("ephemeral shares", () => {
  it("shares a vault secret by name; the link reveals once, then burns", async () => {
    const { masterKey } = await newAccount();
    await putSecret(masterKey, "SUPABASE_KEY", "eyJhbGciOi");
    const res = await shares.POST(
      request("POST", "/api/v1/shares", { headers: bearer(masterKey), body: { secret: "SUPABASE_KEY", ttlSeconds: 600 } }),
    );
    expect(res.status).toBe(201);
    const { id, url, label } = await res.json();
    expect(label).toBe("SUPABASE_KEY");
    const key = new URL(url).hash.slice(1);
    expect(key.length).toBeGreaterThan(40);

    const row = await db.share.findUniqueOrThrow({ where: { id } });
    expect(row.ciphertext).not.toContain("eyJhbGciOi");

    const status = await (await shareStatus.GET(request("GET", `/api/shares/${id}`), params({ id }))).json();
    expect(status.status).toBe("active");

    const wrong = await revealShare(id, (await encryptForShare("x")).key);
    expect(wrong.status).toBe(403);
    const noProof = await reveal.POST(request("POST", `/api/shares/${id}/reveal`, { body: {} }), params({ id }));
    expect(noProof.status).toBe(400);

    const first = await revealShare(id, key);
    expect(first.status).toBe(200);
    expect(await decryptShare(await first.json(), key)).toBe("eyJhbGciOi");

    expect((await revealShare(id, key)).status).toBe(410);
    const after = await db.share.findUniqueOrThrow({ where: { id } });
    expect(after.ciphertext).toBeNull();
    expect(after.consumedAt).not.toBeNull();
  });

  it("only one of many concurrent reveals succeeds", async () => {
    const { masterKey } = await newAccount();
    const { key, ...payload } = await encryptForShare("race");
    const { id } = await (
      await shares.POST(request("POST", "/api/v1/shares", { headers: bearer(masterKey), body: payload }))
    ).json();
    const results = await Promise.all(Array.from({ length: 8 }, () => revealShare(id, key)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 410)).toHaveLength(7);
  });

  it("accepts client-side ciphertext without ever receiving the key", async () => {
    const { cookie } = await newAccount();
    const { key, ...payload } = await encryptForShare("from the browser");
    const res = await shares.POST(request("POST", "/api/v1/shares", { cookie, body: { ...payload, label: "note" } }));
    expect(res.status).toBe(201);
    const { id, url } = await res.json();
    expect(url).not.toContain("#");
    expect(await decryptShare(await (await revealShare(id, key)).json(), key)).toBe("from the browser");
  });

  it("expired shares cannot be revealed", async () => {
    const { masterKey } = await newAccount();
    await putSecret(masterKey, "TTL_TEST", "x");
    const { id, url } = await (
      await shares.POST(request("POST", "/api/v1/shares", { headers: bearer(masterKey), body: { secret: "TTL_TEST" } }))
    ).json();
    await db.share.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await revealShare(id, new URL(url).hash.slice(1))).status).toBe(410);
    const list = await (await shares.GET(request("GET", "/api/v1/shares", { headers: bearer(masterKey) }))).json();
    expect(list.shares[0]).toMatchObject({ id, status: "expired" });
    expect((await db.share.findUniqueOrThrow({ where: { id } })).ciphertext).toBeNull();
  });

  it("owners can revoke an active share; others cannot", async () => {
    const owner = await newAccount();
    const other = await newAccount();
    await putSecret(owner.masterKey, "REVOKE_ME", "x");
    const { id, url } = await (
      await shares.POST(request("POST", "/api/v1/shares", { headers: bearer(owner.masterKey), body: { secret: "REVOKE_ME" } }))
    ).json();
    const denied = await share.DELETE(request("DELETE", `/api/v1/shares/${id}`, { headers: bearer(other.masterKey) }), params({ id }));
    expect(denied.status).toBe(404);
    const ok = await share.DELETE(request("DELETE", `/api/v1/shares/${id}`, { headers: bearer(owner.masterKey) }), params({ id }));
    expect(ok.status).toBe(204);
    expect((await revealShare(id, new URL(url).hash.slice(1))).status).toBe(410);
  });

  it("validates TTL and payload", async () => {
    const { masterKey } = await newAccount();
    const tooLong = await shares.POST(
      request("POST", "/api/v1/shares", { headers: bearer(masterKey), body: { ciphertext: "abc", iv: "x", ttlSeconds: 999999999 } }),
    );
    expect(tooLong.status).toBe(400);
    const badIv = await shares.POST(
      request("POST", "/api/v1/shares", { headers: bearer(masterKey), body: { ciphertext: "abc", iv: "short" } }),
    );
    expect(badIv.status).toBe(400);
    expect((await revealShare("nope", (await encryptForShare("x")).key)).status).toBe(404);
    const { key: _k, verifier: _v, ...noVerifier } = await encryptForShare("x");
    void _k;
    void _v;
    const missing = await shares.POST(request("POST", "/api/v1/shares", { headers: bearer(masterKey), body: noVerifier }));
    expect(missing.status).toBe(400);
  });
});
