import type { NextRequest } from "next/server";
import { requireSession } from "@/lib/auth";
import { handle, json } from "@/lib/http";

export const GET = handle(async (req: NextRequest) => {
  const user = await requireSession(req);
  return json({ email: user.email, masterKeyPrefix: user.masterKeyPrefix, createdAt: user.createdAt });
});
