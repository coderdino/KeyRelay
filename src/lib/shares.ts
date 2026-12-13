import { db } from "./db";
import { timingSafeEqual } from "node:crypto";
import { randomToken, sha256 } from "./crypto";
import { HttpError } from "./http";

export type ShareStatus = "active" | "viewed" | "expired" | "revoked";

const SHARE_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

export function assertShareId(id: string) {
  if (!SHARE_ID_RE.test(id)) throw new HttpError(404, "not_found", "Share not found.");
}

function statusOf(share: { consumedAt: Date | null; revokedAt: Date | null; expiresAt: Date }): ShareStatus {
  if (share.revokedAt) return "revoked";
  if (share.consumedAt) return "viewed";
  if (share.expiresAt.getTime() <= Date.now()) return "expired";
  return "active";
}

export async function createShare(
  userId: string,
  input: { ciphertext: string; iv: string; verifier: string; ttlSeconds: number; label: string | null },
) {
  const share = await db.share.create({
    data: {
      id: randomToken(16),
      userId,
      label: input.label,
      ciphertext: input.ciphertext,
      iv: input.iv,
      keyCheck: sha256(input.verifier),
      expiresAt: new Date(Date.now() + input.ttlSeconds * 1000),
    },
  });
  return { id: share.id, label: share.label, expiresAt: share.expiresAt, createdAt: share.createdAt };
}

export async function listShares(userId: string) {
  await purgeExpiredShares();
  const shares = await db.share.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, label: true, expiresAt: true, createdAt: true, consumedAt: true, revokedAt: true },
  });
  return shares.map((s) => ({ ...s, status: statusOf(s) }));
}

export async function getShareStatus(id: string) {
  assertShareId(id);
  await purgeExpiredShares();
  const share = await db.share.findUnique({
    where: { id },
    select: { label: true, expiresAt: true, consumedAt: true, revokedAt: true },
  });
  if (!share) return { status: "unavailable" as const };
  const status = statusOf(share);
  return status === "active"
    ? { status, label: share.label, expiresAt: share.expiresAt }
    : { status: "unavailable" as const };
}

// Hands out the ciphertext exactly once. The conditional update is the burn:
// only one concurrent caller can flip consumedAt from null.
function keyMatches(keyCheck: string | null, verifier: string) {
  if (keyCheck === null) return true;
  return timingSafeEqual(Buffer.from(sha256(verifier)), Buffer.from(keyCheck));
}

export async function revealShare(id: string, verifier: string) {
  assertShareId(id);
  await purgeExpiredShares();
  const now = new Date();
  const share = await db.share.findUnique({ where: { id } });
  if (!share || statusOf(share) !== "active" || !share.ciphertext || !share.iv) {
    throw new HttpError(410, "gone", "This secret has already been viewed, revoked, or has expired.");
  }
  if (!keyMatches(share.keyCheck, verifier)) {
    throw new HttpError(403, "wrong_key", "This link's key is incorrect. The secret was not revealed.");
  }
  const { count } = await db.share.updateMany({
    where: { id, consumedAt: null, revokedAt: null, expiresAt: { gt: now } },
    data: { consumedAt: now, ciphertext: null, iv: null },
  });
  if (count !== 1) {
    throw new HttpError(410, "gone", "This secret has already been viewed, revoked, or has expired.");
  }
  return { ciphertext: share.ciphertext, iv: share.iv, label: share.label };
}

export async function revokeShare(userId: string, id: string) {
  assertShareId(id);
  const { count } = await db.share.updateMany({
    where: { id, userId, consumedAt: null, revokedAt: null },
    data: { revokedAt: new Date(), ciphertext: null, iv: null },
  });
  if (count === 0) throw new HttpError(404, "not_found", "No active share with that id.");
}

export async function purgeExpiredShares() {
  await db.share.updateMany({
    where: { expiresAt: { lte: new Date() }, ciphertext: { not: null } },
    data: { ciphertext: null, iv: null },
  });
}
