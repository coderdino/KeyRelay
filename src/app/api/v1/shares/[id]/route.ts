import type { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { handle } from "@/lib/http";
import { revokeShare } from "@/lib/shares";

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = handle(async (req: NextRequest, ctx: Ctx) => {
  const { user } = await authenticate(req);
  await revokeShare(user.id, (await ctx.params).id);
  return new Response(null, { status: 204 });
});
