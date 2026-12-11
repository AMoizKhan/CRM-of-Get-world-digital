import { createHash, randomBytes } from "crypto";

export const SESSION_COOKIE = "gwd_session";
export const SESSION_HOURS = 12;

const FALLBACK_PEPPER = "gwd-temp-fallback-session-pepper-2026";

export function sessionPepper() {
  const pepper = process.env.SESSION_PEPPER?.trim();
  if (pepper && pepper.length >= 16) return pepper;
  return FALLBACK_PEPPER;
}

export function newToken() {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string) {
  return createHash("sha256").update(`${sessionPepper()}:${token}`).digest("hex");
}
