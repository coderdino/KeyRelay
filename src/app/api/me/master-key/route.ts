import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { newMasterKey, requireSession } from "@/lib/auth";
import { handle, json } from "@/lib/http";

// Rotating immediately invalidates the previous master key for every app using it.
export const POST = handle(async (req: NextRequest) => {
  const user = await requireSession(req);
  const masterKey = newMasterKey();
  await db.user.update({
    where: { id: user.id },
    data: { masterKeyHash: masterKey.hash, masterKeyPrefix: masterKey.prefix },
  });
  return json({ masterKey: masterKey.key, masterKeyPrefix: masterKey.prefix });
});
