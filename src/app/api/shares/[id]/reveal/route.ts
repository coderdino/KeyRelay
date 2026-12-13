import type { NextRequest } from "next/server";
import { clientIp, handle, json } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { revealShare } from "@/lib/shares";

type Ctx = { params: Promise<{ id: string }> };

// POST (not GET) so link-preview bots and prefetchers can't burn the secret.
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  rateLimit(`share-reveal:${clientIp(req)}`, 60, 60_000);
  return json(await revealShare((await ctx.params).id));
});
