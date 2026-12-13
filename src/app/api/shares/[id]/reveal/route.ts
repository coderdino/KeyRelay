import type { NextRequest } from "next/server";
import { clientIp, handle, json, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { revealShare } from "@/lib/shares";
import { parseVerifier } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };

// POST (not GET) so link-preview bots and prefetchers can't burn the secret.
// The body carries the key verifier, so knowing the URL path alone isn't enough.
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  rateLimit(`share-reveal:${clientIp(req)}`, 60, 60_000);
  const verifier = parseVerifier((await readJson(req)).verifier);
  return json(await revealShare((await ctx.params).id, verifier));
});
