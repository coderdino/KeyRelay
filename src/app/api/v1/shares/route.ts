import type { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { handle, HttpError, json, readJson } from "@/lib/http";
import { getSecretValue } from "@/lib/secrets";
import { encryptForShare } from "@/lib/share-crypto";
import { createShare, listShares } from "@/lib/shares";
import { parseOptionalText, parseSecretName, parseTtl, parseVerifier } from "@/lib/validation";

const B64URL_RE = /^[A-Za-z0-9_-]+$/;
const MAX_CIPHERTEXT_CHARS = 100_000;

function publicOrigin(req: NextRequest) {
  return (process.env.KEYRELAY_PUBLIC_URL ?? req.nextUrl.origin).replace(/\/$/, "");
}

export const GET = handle(async (req: NextRequest) => {
  const { user } = await authenticate(req);
  return json({ shares: await listShares(user.id) });
});

// Two modes:
// - { ciphertext, iv, verifier }: already encrypted client-side (dashboard); the server never sees the key.
// - { secret }: share a vault secret by name; the server encrypts it with a fresh key,
//   returns the full link and forgets the key.
export const POST = handle(async (req: NextRequest) => {
  const { user } = await authenticate(req);
  const body = await readJson(req);
  const ttlSeconds = parseTtl(body.ttlSeconds);
  let label = parseOptionalText(body.label, "label", 128);

  if (typeof body.secret === "string") {
    const name = parseSecretName(body.secret);
    const { value } = await getSecretValue(user.id, name);
    const { key, ...payload } = await encryptForShare(value);
    label ??= name;
    const share = await createShare(user.id, { ...payload, ttlSeconds, label });
    return json({ ...share, url: `${publicOrigin(req)}/s/${share.id}#${key}` }, { status: 201 });
  }

  const { ciphertext, iv } = body;
  if (
    typeof ciphertext !== "string" ||
    typeof iv !== "string" ||
    !B64URL_RE.test(ciphertext) ||
    !B64URL_RE.test(iv) ||
    ciphertext.length > MAX_CIPHERTEXT_CHARS ||
    iv.length !== 16
  ) {
    throw new HttpError(
      400,
      "invalid_share",
      "Provide either `secret` (a vault secret name) or base64url `ciphertext` and a 12-byte `iv`.",
    );
  }
  const verifier = parseVerifier(body.verifier);
  const share = await createShare(user.id, { ciphertext, iv, verifier, ttlSeconds, label });
  return json({ ...share, url: `${publicOrigin(req)}/s/${share.id}` }, { status: 201 });
});
