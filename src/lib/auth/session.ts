import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { can, canAny } from "@/lib/permissions/access";
import { permissionsForModules } from "@/lib/permissions/catalog";
import type { CurrentUser } from "@/types/auth";
import { hashToken, newToken, SESSION_COOKIE, SESSION_HOURS } from "./tokens";

function cookieOptions(expires: Date) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    expires,
  };
}

export function safeNextPath(value: string | null | undefined) {
  if (!value || !value.startsWith("/dashboard") || value.startsWith("//") || value.includes("\\")) {
    return "/dashboard";
  }
  return value;
}

export async function createSession(userId: string) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60 * 1000);
  const headerStore = await headers();
  await prisma.userSession.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      expiresAt,
      userAgent: headerStore.get("user-agent")?.slice(0, 255) ?? null,
      ipAddress: clientIp(headerStore),
    },
  });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, cookieOptions(expiresAt));
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await prisma.userSession.deleteMany({ where: { tokenHash: hashToken(token) } });
  }
  jar.delete(SESSION_COOKIE);
}

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const tokenHash = hashToken(token);
  const roleInclude = {
    select: {
      name: true,
      permissions: { include: { permission: { select: { key: true } } } },
    },
  };

  let session: {
    id: string;
    expiresAt: Date;
    user: {
      id: string;
      name: string;
      email: string;
      phone: string | null;
      designation: string | null;
      department: string | null;
      status: string;
      roleId: string;
      timezone: string;
      deletedAt: Date | null;
      allowedModules?: unknown;
      role: { name: string; permissions: { permission: { key: string } }[] };
    };
  } | null;

  try {
    session = await prisma.userSession.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        expiresAt: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            designation: true,
            department: true,
            status: true,
            roleId: true,
            timezone: true,
            deletedAt: true,
            allowedModules: true,
            role: roleInclude,
          },
        },
      },
    });
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
    if (code !== "42703" && code !== "P2022") throw error;
    session = await prisma.userSession.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        expiresAt: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            designation: true,
            department: true,
            status: true,
            roleId: true,
            timezone: true,
            deletedAt: true,
            role: roleInclude,
          },
        },
      },
    });
  }

  if (!session || session.expiresAt.getTime() <= Date.now()) {
    if (session) await prisma.userSession.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }

  const user = session.user;
  if (user.deletedAt || user.status !== "ACTIVE") return null;

  const customModules =
    user.role.name !== "SUPER_ADMIN" && Array.isArray(user.allowedModules)
      ? user.allowedModules.filter((item): item is string => typeof item === "string")
      : null;

  const permissions = customModules
    ? permissionsForModules(customModules)
    : user.role.permissions.map((item) => item.permission.key);

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    designation: user.designation,
    department: user.department,
    status: user.status,
    roleId: user.roleId,
    role: user.role.name,
    permissions,
    timezone: user.timezone,
  };
});

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function authorize(permission: string) {
  const user = await getCurrentUser();
  if (!user) return { ok: false as const, error: "Your session has expired. Sign in again." };
  if (!can(user, permission)) return { ok: false as const, error: "You do not have permission to do that." };
  return { ok: true as const, user };
}

export async function authorizeAny(permissions: string[]) {
  const user = await getCurrentUser();
  if (!user) return { ok: false as const, error: "Your session has expired. Sign in again." };
  if (!canAny(user, permissions)) return { ok: false as const, error: "You do not have permission to do that." };
  return { ok: true as const, user };
}

export function clientIp(headerStore: Headers) {
  const forwarded = headerStore.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim().slice(0, 64) || null;
  return headerStore.get("x-real-ip")?.slice(0, 64) ?? null;
}
