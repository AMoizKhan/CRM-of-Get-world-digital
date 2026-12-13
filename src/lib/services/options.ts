import "server-only";
import { prisma } from "@/lib/db";
import { can } from "@/lib/permissions/access";
import { projectWhere } from "@/lib/scope";
import type { CurrentUser } from "@/types/auth";

export async function activeUsers() {
  return prisma.user.findMany({
    where: { deletedAt: null, status: "ACTIVE" },
    select: { id: true, name: true, email: true, designation: true },
    orderBy: { name: "asc" },
  });
}

export async function clientOptions() {
  return prisma.client.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true, companyName: true },
    orderBy: { name: "asc" },
  });
}

export async function projectOptions(user: CurrentUser) {
  return prisma.project.findMany({
    where: projectWhere(user, { archivedAt: null }),
    select: { id: true, name: true, code: true, clientId: true },
    orderBy: { name: "asc" },
  });
}

export async function rolesForActor(user: CurrentUser) {
  const roles = await prisma.role.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, description: true } });
  if (can(user, "users.create") && user.role !== "SUPER_ADMIN") {
    return roles.filter((role) => role.name !== "SUPER_ADMIN");
  }
  return roles;
}

export async function companySettings() {
  return prisma.companySetting.upsert({
    where: { id: "default" },
    update: {},
    create: { id: "default" },
  });
}
