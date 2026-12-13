import type { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { handle, json, readJson } from "@/lib/http";
import { deleteSecret, getSecretValue, upsertSecret } from "@/lib/secrets";
import { parseOptionalText, parseSecretName, parseSecretValue } from "@/lib/validation";

type Ctx = { params: Promise<{ name: string }> };

export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  const { user } = await authenticate(req);
  const name = parseSecretName((await ctx.params).name);
  return json(await getSecretValue(user.id, name));
});

export const PUT = handle(async (req: NextRequest, ctx: Ctx) => {
  const { user } = await authenticate(req);
  const name = parseSecretName((await ctx.params).name);
  const body = await readJson(req);
  const value = parseSecretValue(body.value);
  const description =
    "description" in body ? parseOptionalText(body.description, "description", 500) : undefined;
  const { secret, created } = await upsertSecret(user.id, name, value, description);
  return json(secret, { status: created ? 201 : 200 });
});

export const DELETE = handle(async (req: NextRequest, ctx: Ctx) => {
  const { user } = await authenticate(req);
  const name = parseSecretName((await ctx.params).name);
  await deleteSecret(user.id, name);
  return new Response(null, { status: 204 });
});
