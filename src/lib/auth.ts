import type { NextRequest, NextResponse } from "next/server";
import type { User } from "@prisma/client";
import { db } from "./db";
import { HttpError } from "./http";
import { generateMasterKey, MASTER_KEY_PREFIX, randomToken, sha256 } from "./crypto";

export const SESSION_COOKIE = "kr_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type AuthMethod = "master_key" | "session";

export function newMasterKey() {
  const key = generateMasterKey();
  return { key, hash: sha256(key), prefix: key.slice(0, MASTER_KEY_PREFIX.length + 6) };
}

export async function createSession(res: NextResponse, userId: string) {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.session.create({ data: { id: sha256(token), userId, expiresAt } });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession(req: NextRequest, res: NextResponse) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { id: sha256(token) } });
  res.cookies.delete(SESSION_COOKIE);
}

async function userFromSession(req: NextRequest): Promise<User | null> {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await db.session.findUnique({ where: { id: sha256(token) }, include: { user: true } });
  if (!session) return null;
  if (session.expiresAt.getTime() <= Date.now()) {
    await db.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }
  return session.user;
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// Cookie-authenticated writes must come from our own origin (CSRF defence on top of SameSite=Lax).
function assertSameOrigin(req: NextRequest) {
  if (SAFE_METHODS.has(req.method)) return;
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) {
    throw new HttpError(403, "bad_origin", "Cross-origin request rejected.");
  }
}

// Accepts `Authorization: Bearer <master key>` (apps, CLI) or the dashboard session cookie.
export async function authenticate(req: NextRequest): Promise<{ user: User; method: AuthMethod }> {
  const header = req.headers.get("authorization");
  if (header) {
    const [scheme, key] = header.split(" ");
    if (scheme?.toLowerCase() !== "bearer" || !key?.startsWith(MASTER_KEY_PREFIX)) {
      throw new HttpError(401, "unauthorized", "Use `Authorization: Bearer <master key>`.");
    }
    const user = await db.user.findUnique({ where: { masterKeyHash: sha256(key) } });
    if (!user) throw new HttpError(401, "unauthorized", "Invalid master key.");
    return { user, method: "master_key" };
  }
  const user = await userFromSession(req);
  if (!user) throw new HttpError(401, "unauthorized", "Not signed in.");
  assertSameOrigin(req);
  return { user, method: "session" };
}

export async function requireSession(req: NextRequest): Promise<User> {
  const { user, method } = await authenticate(req);
  if (method !== "session") {
    throw new HttpError(403, "session_required", "This action is only available from the dashboard.");
  }
  return user;
}
