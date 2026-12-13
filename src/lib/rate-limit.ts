import { HttpError } from "./http";

const buckets = new Map<string, { count: number; resetAt: number }>();

// Fixed-window in-memory limiter; good enough for a single-instance deployment.
export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  bucket.count++;
  if (bucket.count > limit) {
    throw new HttpError(429, "rate_limited", "Too many requests. Try again shortly.");
  }
}

export function resetRateLimits() {
  buckets.clear();
}
