import { HttpError } from "./http";

export const SECRET_NAME_RE = /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/;
export const MAX_SECRET_BYTES = 64 * 1024;
export const MIN_TTL_SECONDS = 60;
export const MAX_TTL_SECONDS = 7 * 24 * 60 * 60;
export const DEFAULT_TTL_SECONDS = 60 * 60;

export function parseEmail(value: unknown): string {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new HttpError(400, "invalid_email", "Enter a valid email address.");
  }
  return email;
}

export function parsePassword(value: unknown): string {
  if (typeof value !== "string" || value.length < 8 || value.length > 256) {
    throw new HttpError(400, "invalid_password", "Password must be 8-256 characters.");
  }
  return value;
}

export function parseSecretName(value: unknown): string {
  if (typeof value !== "string" || !SECRET_NAME_RE.test(value)) {
    throw new HttpError(
      400,
      "invalid_name",
      "Secret names must start with a letter or underscore and contain only letters, digits, _ . - (max 128).",
    );
  }
  return value;
}

export function parseSecretValue(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new HttpError(400, "invalid_value", "Secret value must be a non-empty string.");
  }
  if (new TextEncoder().encode(value).length > MAX_SECRET_BYTES) {
    throw new HttpError(400, "value_too_large", "Secret value must be at most 64 KB.");
  }
  return value;
}

export function parseOptionalText(value: unknown, field: string, max: number): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.length > max) {
    throw new HttpError(400, `invalid_${field}`, `${field} must be a string of at most ${max} characters.`);
  }
  return value;
}

const VERIFIER_RE = /^[A-Za-z0-9_-]{43}$/;

export function parseVerifier(value: unknown): string {
  if (typeof value !== "string" || !VERIFIER_RE.test(value)) {
    throw new HttpError(400, "invalid_verifier", "`verifier` must be the base64url SHA-256 key verifier.");
  }
  return value;
}

export function parseTtl(value: unknown): number {
  if (value === undefined || value === null) return DEFAULT_TTL_SECONDS;
  const ttl = Number(value);
  if (!Number.isInteger(ttl) || ttl < MIN_TTL_SECONDS || ttl > MAX_TTL_SECONDS) {
    throw new HttpError(
      400,
      "invalid_ttl",
      `ttlSeconds must be an integer between ${MIN_TTL_SECONDS} and ${MAX_TTL_SECONDS}.`,
    );
  }
  return ttl;
}
