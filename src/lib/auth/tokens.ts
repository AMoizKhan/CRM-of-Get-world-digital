import { createHash, randomBytes } from "crypto";

export const SESSION_COOKIE = "gwd_session";
export const SESSION_HOURS = 12;

export function newToken() {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string) {
  const pepper = process.env.SESSION_PEPPER;
  if (!pepper || pepper.length < 16) {
    throw new Error("SESSION_PEPPER must be set to a long random string.");
  }
  return createHash("sha256").update(`${pepper}:${token}`).digest("hex");
}
