import type { NextRequest } from "next/server";
import { destroySession } from "@/lib/auth";
import { handle, json } from "@/lib/http";

export const POST = handle(async (req: NextRequest) => {
  const res = json({ ok: true });
  await destroySession(req, res);
  return res;
});
