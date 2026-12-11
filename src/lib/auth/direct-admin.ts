import "server-only";
import { createHmac, timingSafeEqual } from "crypto";
import { ROLE_PERMISSIONS } from "@/lib/permissions/catalog";
import type { CurrentUser } from "@/types/auth";
import { sessionPepper } from "./tokens";

export const DIRECT_ADMIN_ID = "direct-super-admin";
const DIRECT_PREFIX = "direct.";

function directAdminConfig() {
  return {
    email: (process.env.SEED_ADMIN_EMAIL?.trim() || "owner@getworld.digital").toLowerCase(),
    password: process.env.SEED_ADMIN_PASSWORD || "Gwd-Local-Owner-2026!xK9",
    name: process.env.SEED_ADMIN_NAME?.trim() || "GetWorld Owner",
  };
}

function safeEqual(a: string, b: string) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function isDirectAdminCredentials(email: string, password: string) {
  const cfg = directAdminConfig();
  return safeEqual(email.trim().toLowerCase(), cfg.email) && safeEqual(password, cfg.password);
}

function signDirectPayload(expiresMs: string) {
  const cfg = directAdminConfig();
  return createHmac("sha256", sessionPepper())
    .update(`${DIRECT_ADMIN_ID}:${cfg.email}:${expiresMs}`)
    .digest("hex");
}

export function createDirectSessionToken(expiresAt: Date) {
  const expiresMs = String(expiresAt.getTime());
  const sig = signDirectPayload(expiresMs);
  return `${DIRECT_PREFIX}${expiresMs}.${sig}`;
}

export function isDirectSessionToken(token: string) {
  return token.startsWith(DIRECT_PREFIX);
}

export function verifyDirectSessionToken(token: string): CurrentUser | null {
  if (!isDirectSessionToken(token)) return null;
  const rest = token.slice(DIRECT_PREFIX.length);
  const parts = rest.split(".");
  if (parts.length !== 2) return null;
  const [expiresMs, sig] = parts;
  const expiry = Number(expiresMs);
  if (!Number.isFinite(expiry) || expiry <= Date.now()) return null;
  const expected = signDirectPayload(expiresMs);
  if (!safeEqual(sig, expected)) return null;

  const cfg = directAdminConfig();
  return {
    id: DIRECT_ADMIN_ID,
    name: cfg.name,
    email: cfg.email,
    phone: null,
    designation: "Super Admin",
    department: "Management",
    status: "ACTIVE",
    roleId: "direct-super-admin-role",
    role: "SUPER_ADMIN",
    permissions: [...ROLE_PERMISSIONS.SUPER_ADMIN],
    timezone: "UTC",
  };
}
