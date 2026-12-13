import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function json(data: unknown, init?: ResponseInit) {
  const res = NextResponse.json(data, init);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export function errorResponse(err: unknown) {
  if (err instanceof HttpError) {
    return json({ error: { code: err.code, message: err.message } }, { status: err.status });
  }
  console.error(err);
  return json({ error: { code: "internal_error", message: "Something went wrong." } }, { status: 500 });
}

export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A) => {
    try {
      return await fn(...args);
    } catch (err) {
      unstable_rethrow(err);
      return errorResponse(err);
    }
  };
}

const MAX_BODY_BYTES = 256 * 1024;

async function readText(req: Request, limit: number): Promise<string> {
  if (Number(req.headers.get("content-length")) > limit) throw tooLarge();
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const tooLarge = () => new HttpError(413, "body_too_large", "Request body is too large.");

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  // Requiring application/json forces a CORS preflight, so cross-site forms can't post here.
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "unsupported_media_type", "Content-Type must be application/json.");
  }
  let body: unknown;
  try {
    body = JSON.parse(await readText(req, MAX_BODY_BYTES));
  } catch (err) {
    if (err instanceof HttpError) throw err;
  }
  if (body && typeof body === "object" && !Array.isArray(body)) return body as Record<string, unknown>;
  throw new HttpError(400, "invalid_json", "Request body must be a JSON object.");
}

// Prefer the address our nearest proxy recorded: x-real-ip, else the last X-Forwarded-For hop.
// The leftmost X-Forwarded-For entry is whatever the caller claimed.
export function clientIp(req: Request): string {
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "local";
}
