import type { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { listSecrets } from "@/lib/secrets";

export const GET = handle(async (req: NextRequest) => {
  const { user } = await authenticate(req);
  return json({ secrets: await listSecrets(user.id) });
});
