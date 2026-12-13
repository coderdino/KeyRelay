import type { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { exportSecrets, toDotenv } from "@/lib/secrets";

export const GET = handle(async (req: NextRequest) => {
  const { user } = await authenticate(req);
  const env = await exportSecrets(user.id);
  if (req.nextUrl.searchParams.get("format") === "dotenv") {
    return new Response(toDotenv(env), {
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  return json(env);
});
