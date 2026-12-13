import { NextRequest } from "next/server";

export const ORIGIN = "http://localhost:3000";

type Opts = { body?: unknown; headers?: Record<string, string>; cookie?: string; origin?: string | null };

export function request(method: string, path: string, opts: Opts = {}) {
  const headers: Record<string, string> = { host: "localhost:3000" };
  if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  Object.assign(headers, opts.headers);
  return new NextRequest(new URL(path, ORIGIN), {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
}

export const bearer = (key: string) => ({ authorization: `Bearer ${key}` });

export const params = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });

export function sessionCookie(res: Response): string {
  const match = res.headers.get("set-cookie")?.match(/kr_session=([^;]+)/);
  if (!match) throw new Error("no session cookie");
  return `kr_session=${match[1]}`;
}
