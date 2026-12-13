import type { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { createSession, newMasterKey } from "@/lib/auth";
import { hashPassword } from "@/lib/crypto";
import { clientIp, handle, HttpError, json, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { parseEmail, parsePassword } from "@/lib/validation";

export const POST = handle(async (req: NextRequest) => {
  rateLimit(`signup:${clientIp(req)}`, 10, 60_000);
  const body = await readJson(req);
  const email = parseEmail(body.email);
  const password = parsePassword(body.password);
  const masterKey = newMasterKey();
  let user;
  try {
    user = await db.user.create({
      data: {
        email,
        passwordHash: await hashPassword(password),
        masterKeyHash: masterKey.hash,
        masterKeyPrefix: masterKey.prefix,
      },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new HttpError(409, "email_taken", "An account with that email already exists.");
    }
    throw err;
  }
  const res = json({ email: user.email, masterKey: masterKey.key }, { status: 201 });
  await createSession(res, user.id);
  return res;
});
