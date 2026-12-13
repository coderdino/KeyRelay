import type { NextRequest } from "next/server";
import { clientIp, handle, json } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { getShareStatus } from "@/lib/shares";

type Ctx = { params: Promise<{ id: string }> };

// Public, non-consuming: lets the reveal page say "already burned" before the click.
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  rateLimit(`share-status:${clientIp(req)}`, 120, 60_000);
  return json(await getShareStatus((await ctx.params).id));
});
