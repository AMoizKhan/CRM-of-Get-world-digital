import "server-only";
import { prisma } from "@/lib/db";
import { can } from "@/lib/permissions/access";
import { projectWhere } from "@/lib/scope";
import type { CurrentUser } from "@/types/auth";

export async function activeUsers() {
  try {
    return await prisma.user.findMany({
      where: { deletedAt: null, status: "ACTIVE" },
      select: { id: true, name: true, email: true, designation: true },
      orderBy: { name: "asc" },
    });
  } catch {
    return [];
  }
}

export async function clientOptions() {
  try {
    return await prisma.client.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, companyName: true },
      orderBy: { name: "asc" },
    });
  } catch {
    return [];
  }
}

export async function projectOptions(user: CurrentUser) {
  try {
    return await prisma.project.findMany({
      where: projectWhere(user, { archivedAt: null }),
      select: { id: true, name: true, code: true, clientId: true },
      orderBy: { name: "asc" },
    });
  } catch {
    return [];
  }
}

export async function rolesForActor(user: CurrentUser) {
  try {
    const roles = await prisma.role.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, description: true },
    });
    if (can(user, "users.create") && user.role !== "SUPER_ADMIN") {
      return roles.filter((role) => role.name !== "SUPER_ADMIN");
    }
    return roles;
  } catch {
    return [];
  }
}

export async function companySettings() {
  try {
    return await prisma.companySetting.upsert({
      where: { id: "default" },
      update: {},
      create: { id: "default" },
    });
  } catch {
    return {
      id: "default",
      companyName: "GetWorld Digital",
      website: "https://getworld.digital",
      email: "hello@getworld.digital",
      phone: null as string | null,
      address: null as string | null,
      invoicePrefix: "GWD",
      currency: "USD",
      timezone: "UTC",
      taxRate: "0",
      invoiceNotes: null as string | null,
      logoStoredName: null as string | null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }
}
