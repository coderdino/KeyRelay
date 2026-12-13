import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { createSession } from "@/lib/auth";
import { hashPassword, isLegacyPasswordHash, verifyPassword } from "@/lib/crypto";
import { clientIp, handle, HttpError, json, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { parseEmail } from "@/lib/validation";

// Verified against when the email doesn't exist, so response timing doesn't reveal accounts.
const DUMMY_HASH =
  "scrypt$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==";

export const POST = handle(async (req: NextRequest) => {
  rateLimit(`login:${clientIp(req)}`, 10, 60_000);
  const body = await readJson(req);
  const email = parseEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  const user = await db.user.findUnique({ where: { email } });
  const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) throw new HttpError(401, "invalid_credentials", "Incorrect email or password.");
  if (isLegacyPasswordHash(user.passwordHash)) {
    await db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password) } });
  }
  const res = json({ email: user.email });
  await createSession(res, user.id);
  return res;
});
