import "server-only";
import { prisma } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { ALL_PERMISSION_KEYS } from "@/lib/permissions/catalog";
import { can } from "@/lib/permissions/access";
import type { CurrentUser } from "@/types/auth";

export async function listRoles(user: CurrentUser) {
  if (!can(user, "roles.read")) throw new Error("You do not have permission to do that.");
  try {
    return await prisma.role.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        description: true,
        isSystem: true,
        _count: { select: { users: true } },
      },
    });
  } catch {
    return [];
  }
}

export async function getRole(user: CurrentUser, id: string) {
  if (!can(user, "roles.read")) throw new Error("You do not have permission to do that.");
  return prisma.role.findUnique({
    where: { id },
    include: {
      permissions: { include: { permission: { select: { id: true, key: true, description: true, module: true } } } },
      _count: { select: { users: true } },
    },
  });
}

export async function updateRolePermissions(user: CurrentUser, roleId: string, permissionKeys: string[]) {
  if (!can(user, "roles.manage")) throw new Error("You do not have permission to do that.");

  const role = await prisma.role.findUnique({
    where: { id: roleId },
    include: { permissions: { include: { permission: { select: { key: true } } } } },
  });
  if (!role) throw new Error("Role not found.");

  const valid = new Set<string>(ALL_PERMISSION_KEYS);
  const keys = [...new Set(permissionKeys.filter((key) => valid.has(key)))].sort();

  if (role.name === "SUPER_ADMIN") {
    const current = role.permissions.map((item) => item.permission.key).sort();
    if (current.join("|") !== keys.join("|")) {
      throw new Error("The Super Admin role permission set cannot be changed.");
    }
    return;
  }

  const permissions = await prisma.permission.findMany({
    where: { key: { in: keys } },
    select: { id: true, key: true },
  });

  await prisma.$transaction(async (tx) => {
    await tx.rolePermission.deleteMany({ where: { roleId } });
    if (permissions.length) {
      await tx.rolePermission.createMany({
        data: permissions.map((permission) => ({ roleId, permissionId: permission.id })),
      });
    }
  });

  await logActivity({
    userId: user.id,
    action: "user.permissions_changed",
    entityType: "Role",
    entityId: roleId,
    metadata: { role: role.name, permissions: keys },
  });
}