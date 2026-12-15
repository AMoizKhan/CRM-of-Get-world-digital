import "server-only";
import { randomBytes } from "crypto";
import { prisma } from "@/lib/db";
import { hashPassword, passwordError } from "@/lib/auth/password";
import { hashToken, newToken } from "@/lib/auth/tokens";
import { logActivity } from "@/lib/activity";
import { can, canDeactivateUser, roleChangeError } from "@/lib/permissions/access";
import { PERMISSION_MODULES, VALID_MODULE_KEYS, modulesFromPermissions } from "@/lib/permissions/catalog";
import { emptyToNull } from "@/lib/utils";
import { asDate } from "@/lib/values";
import type { UserInput } from "@/lib/validation/schemas";
import type { CurrentUser } from "@/types/auth";
import { DbJson, type Db as Prisma, type JsonNullValue, type UserStatus } from "@/lib/db/types";

const profileSelect = {
  id: true,
  name: true,
  email: true,
  savedPassword: true,
  phone: true,
  designation: true,
  department: true,
  joiningDate: true,
  status: true,
  roleId: true,
  timezone: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  role: { select: { id: true, name: true, description: true } },
} satisfies Prisma.UserSelect;

function whereFor(query: { q?: string; status?: string }, teamDirectory: boolean): Prisma.UserWhereInput {
  return {
    ...(teamDirectory
      ? { deletedAt: null, status: "ACTIVE" as UserStatus }
      : {
          ...(query.status ? { status: query.status as UserStatus } : { deletedAt: null }),
        }),
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: "insensitive" } },
            { email: { contains: query.q, mode: "insensitive" } },
            { designation: { contains: query.q, mode: "insensitive" } },
            { department: { contains: query.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
}

export async function listTeam(
  user: CurrentUser,
  query: { q?: string; skip: number; pageSize: number },
) {
  if (!can(user, "team.read")) throw new Error("You do not have permission to do that.");
  const where = whereFor(query, true);
  const [items, total] = await Promise.all([
    prisma.user.findMany({
      where,
      skip: query.skip,
      take: query.pageSize,
      orderBy: { name: "asc" },
      select: profileSelect,
    }),
    prisma.user.count({ where }),
  ]);
  return { items, total };
}

export async function listUsers(
  user: CurrentUser,
  query: { q?: string; status?: string; skip: number; pageSize: number },
) {
  if (!can(user, "users.read")) throw new Error("You do not have permission to do that.");
  const where = whereFor(query, false);
  const [items, total] = await Promise.all([
    prisma.user.findMany({
      where,
      skip: query.skip,
      take: query.pageSize,
      orderBy: { createdAt: "desc" },
      select: profileSelect,
    }),
    prisma.user.count({ where }),
  ]);
  return { items, total };
}

export async function getTeamMember(user: CurrentUser, id: string) {
  if (!can(user, "team.read")) throw new Error("You do not have permission to do that.");
  return prisma.user.findFirst({
    where: { id, deletedAt: null, status: "ACTIVE" },
    select: {
      ...profileSelect,
      projectMemberships: {
        take: 8,
        select: { project: { select: { id: true, name: true, code: true, status: true } } },
      },
      assignedTasks: {
        where: { deletedAt: null, status: { notIn: ["COMPLETED", "CANCELLED"] } },
        take: 8,
        orderBy: { deadline: "asc" },
        select: { id: true, title: true, status: true, deadline: true },
      },
    },
  });
}

export async function getUserAccount(user: CurrentUser, id: string) {
  if (!can(user, "users.read")) throw new Error("You do not have permission to do that.");
  const row = await prisma.user.findFirst({
    where: { id },
    select: {
      ...profileSelect,
      deletedAt: true,
      allowedModules: true,
      role: {
        select: {
          id: true,
          name: true,
          description: true,
          permissions: { include: { permission: { select: { key: true } } } },
        },
      },
      projectMemberships: {
        take: 8,
        select: { project: { select: { id: true, name: true, code: true, status: true } } },
      },
      assignedTasks: {
        where: { deletedAt: null },
        take: 8,
        orderBy: { updatedAt: "desc" },
        select: { id: true, title: true, status: true, deadline: true },
      },
    },
  });
  if (!row) return null;
  const resolvedModules =
    row.role.name === "SUPER_ADMIN"
      ? PERMISSION_MODULES.map((m) => m.key)
      : Array.isArray(row.allowedModules)
        ? row.allowedModules.filter((m): m is string => typeof m === "string")
        : modulesFromPermissions(row.role.permissions.map((p) => p.permission.key));
  return { ...row, resolvedModules };
}

export async function getUserForEdit(user: CurrentUser, id: string, mode: "team" | "users") {
  if (mode === "team" && !can(user, "team.update")) throw new Error("You do not have permission to do that.");
  if (mode === "users" && !can(user, "users.update")) throw new Error("You do not have permission to do that.");
  const row = await prisma.user.findFirst({
    where: { id, deletedAt: null },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      designation: true,
      department: true,
      joiningDate: true,
      status: true,
      roleId: true,
      allowedModules: true,
      role: {
        select: {
          name: true,
          permissions: { include: { permission: { select: { key: true } } } },
        },
      },
    },
  });
  if (!row) return null;
  const resolvedModules = Array.isArray(row.allowedModules)
    ? row.allowedModules.filter((m): m is string => typeof m === "string")
    : modulesFromPermissions(row.role.permissions.map((p) => p.permission.key));
  return { ...row, resolvedModules };
}

function sanitizeAllowedModules(
  actor: CurrentUser,
  targetRoleName: string,
  modules?: string[],
): Prisma.InputJsonValue | JsonNullValue | undefined {
  if (targetRoleName === "SUPER_ADMIN") return DbJson.JsonNull;
  if (modules === undefined) return undefined;
  const restricted = new Set(PERMISSION_MODULES.filter((m) => m.superAdminOnly).map((m) => m.key));
  const cleaned = [...new Set(modules)].filter((key) => {
    if (!VALID_MODULE_KEYS.has(key)) return false;
    if (actor.role !== "SUPER_ADMIN" && restricted.has(key)) return false;
    return true;
  });
  return cleaned;
}

async function assertRoleChange(actor: CurrentUser, targetId: string, nextRoleId: string) {
  const [target, nextRole] = await Promise.all([
    prisma.user.findUnique({
      where: { id: targetId },
      select: { id: true, role: { select: { name: true } } },
    }),
    prisma.role.findUnique({ where: { id: nextRoleId }, select: { name: true } }),
  ]);
  if (!target || !nextRole) throw new Error("User or role not found.");
  const err = roleChangeError({
    actorRole: actor.role,
    actorId: actor.id,
    targetRole: target.role.name,
    targetId: target.id,
    nextRole: nextRole.name,
  });
  if (err) throw new Error(err);
  if (nextRole.name === "SUPER_ADMIN" && actor.role !== "SUPER_ADMIN") {
    throw new Error("Only a Super Admin can assign the Super Admin role.");
  }
  const roles = await prisma.role.findMany({ where: { id: nextRoleId }, select: { name: true } });
  if (!roles.length) throw new Error("Role not found.");
}

function userData(input: UserInput) {
  return {
    name: input.name.trim(),
    email: input.email.trim().toLowerCase(),
    phone: emptyToNull(input.phone),
    designation: emptyToNull(input.designation),
    department: emptyToNull(input.department),
    joiningDate: asDate(input.joiningDate),
    roleId: input.roleId,
    status: input.status,
  };
}

export async function createUserAccount(
  actor: CurrentUser,
  input: UserInput,
  mode: "team" | "users",
) {
  if (mode === "team" && !can(actor, "team.create")) throw new Error("You do not have permission to do that.");
  if (mode === "users" && !can(actor, "users.create")) throw new Error("You do not have permission to do that.");

  const passwordMode: "manual" | "invite" = input.passwordMode === "invite" ? "invite" : "manual";
  const manualPassword = input.password?.trim() || "";
  if (passwordMode === "manual") {
    const policy = passwordError(manualPassword);
    if (policy) throw new Error(policy);
  }

  const nextRole = await prisma.role.findUnique({ where: { id: input.roleId }, select: { name: true } });
  if (!nextRole) throw new Error("Role not found.");
  if (nextRole.name === "SUPER_ADMIN" && actor.role !== "SUPER_ADMIN") {
    throw new Error("Only a Super Admin can assign the Super Admin role.");
  }

  const existing = await prisma.user.findUnique({ where: { email: userData(input).email }, select: { id: true } });
  if (existing) throw new Error("That email is already in use.");

  const rawInitialSecret =
    passwordMode === "invite" ? randomBytes(24).toString("hex") : manualPassword;
  const passwordHash = await hashPassword(rawInitialSecret);
  const allowedModules = sanitizeAllowedModules(actor, nextRole.name, input.allowedModules);
  const created = await prisma.user.create({
    data: {
      ...userData(input),
      passwordHash,
      savedPassword: passwordMode === "invite" ? "Pending (Invite Sent)" : manualPassword,
      mustChangePassword: passwordMode === "invite",
      ...(allowedModules !== undefined ? { allowedModules } : {}),
    },
    select: { id: true, name: true, email: true },
  });

  let setupToken: string | null = null;
  if (passwordMode === "invite") {
    setupToken = newToken();
    await prisma.passwordResetToken.create({
      data: {
        userId: created.id,
        tokenHash: hashToken(setupToken),
        expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
      },
    });
  }

  await logActivity({
    userId: actor.id,
    action: "user.created",
    entityType: "User",
    entityId: created.id,
    metadata: { name: created.name, email: created.email, passwordMode },
  });
  return { ...created, roleName: nextRole.name, setupToken, passwordMode };
}

export async function updateUserAccount(
  actor: CurrentUser,
  id: string,
  input: UserInput,
  mode: "team" | "users",
) {
  if (mode === "team" && !can(actor, "team.update")) throw new Error("You do not have permission to do that.");
  if (mode === "users" && !can(actor, "users.update")) throw new Error("You do not have permission to do that.");
  const existing = await prisma.user.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, email: true, role: { select: { name: true } } },
  });
  if (!existing) throw new Error("User not found.");

  await assertRoleChange(actor, id, input.roleId);

  const email = userData(input).email;
  if (email !== existing.email) {
    const clash = await prisma.user.findFirst({ where: { email, NOT: { id: id } }, select: { id: true } });
    if (clash) throw new Error("That email is already in use.");
  }

  const password = input.password?.trim() || "";
  let passwordHash: string | undefined;
  if (password) {
    const policy = passwordError(password);
    if (policy) throw new Error(policy);
    passwordHash = await hashPassword(password);
  }

  const nextRole = await prisma.role.findUnique({ where: { id: input.roleId }, select: { name: true } });
  const allowedModules = nextRole
    ? sanitizeAllowedModules(actor, nextRole.name, input.allowedModules)
    : undefined;

  const updated = await prisma.user.update({
    where: { id },
    data: {
      ...userData(input),
      ...(allowedModules !== undefined ? { allowedModules } : {}),
      ...(passwordHash ? { passwordHash, savedPassword: password, mustChangePassword: false } : {}),
    },
    select: { id: true, name: true },
  });
  await logActivity({
    userId: actor.id,
    action: "user.updated",
    entityType: "User",
    entityId: id,
    metadata: { name: updated.name },
  });
  return updated;
}

export async function deactivateUser(actor: CurrentUser, id: string) {
  if (!can(actor, "users.delete")) throw new Error("You do not have permission to do that.");
  const target = await prisma.user.findUnique({
    where: { id },
    select: { id: true, name: true, status: true, role: { select: { name: true } } },
  });
  if (!target) throw new Error("User not found.");
  const err = canDeactivateUser({
    actorRole: actor.role,
    actorId: actor.id,
    targetRole: target.role.name,
    targetId: target.id,
  });
  if (err) throw new Error(err);
  if (target.role.name === "SUPER_ADMIN") {
    const remaining = await prisma.user.count({
      where: { status: "ACTIVE", deletedAt: null, role: { name: "SUPER_ADMIN" }, NOT: { id } },
    });
    if (remaining < 1) throw new Error("The last Super Admin cannot be deactivated.");
  }
  if (target.status === "INACTIVE") return;
  await prisma.user.update({
    where: { id },
    data: { status: "INACTIVE", deletedAt: null },
  });
  await prisma.userSession.deleteMany({ where: { userId: id } });
  await logActivity({
    userId: actor.id,
    action: "user.deactivated",
    entityType: "User",
    entityId: id,
    metadata: { name: target.name },
  });
}

export async function deleteUserAccount(actor: CurrentUser, id: string) {
  if (!can(actor, "users.delete")) throw new Error("You do not have permission to do that.");
  const target = await prisma.user.findUnique({
    where: { id },
    select: { id: true, name: true, status: true, role: { select: { name: true } } },
  });
  if (!target) throw new Error("User not found.");
  const err = canDeactivateUser({
    actorRole: actor.role,
    actorId: actor.id,
    targetRole: target.role.name,
    targetId: target.id,
  });
  if (err) throw new Error(err);
  if (target.role.name === "SUPER_ADMIN") {
    const remaining = await prisma.user.count({
      where: { status: "ACTIVE", deletedAt: null, role: { name: "SUPER_ADMIN" }, NOT: { id } },
    });
    if (remaining < 1) throw new Error("The last Super Admin cannot be deleted.");
  }
  await prisma.user.update({
    where: { id },
    data: { status: "INACTIVE", deletedAt: new Date() },
  });
  await prisma.userSession.deleteMany({ where: { userId: id } });
  await logActivity({
    userId: actor.id,
    action: "user.deleted",
    entityType: "User",
    entityId: id,
    metadata: { name: target.name },
  });
}

export async function activateUser(actor: CurrentUser, id: string) {
  if (!can(actor, "users.delete")) throw new Error("You do not have permission to do that.");
  const target = await prisma.user.findUnique({
    where: { id },
    select: { id: true, name: true, role: { select: { name: true } } },
  });
  if (!target) throw new Error("User not found.");
  if (target.role.name === "SUPER_ADMIN" && actor.role !== "SUPER_ADMIN") {
    throw new Error("Only a Super Admin can change a Super Admin account.");
  }
  await prisma.user.update({
    where: { id },
    data: { status: "ACTIVE", deletedAt: null },
  });
  await logActivity({
    userId: actor.id,
    action: "user.activated",
    entityType: "User",
    entityId: id,
    metadata: { name: target.name },
  });
}