import "server-only";
import { prisma } from "@/lib/db";
import { can } from "@/lib/permissions/access";
import type { CurrentUser } from "@/types/auth";
import type { Prisma } from "../../../generated/prisma/client";

export async function listActivityLogs(
  user: CurrentUser,
  query: { q?: string; action?: string; skip: number; pageSize: number },
) {
  if (!can(user, "activity.read")) throw new Error("You do not have permission to do that.");
  const where: Prisma.ActivityLogWhereInput = {
    ...(query.action ? { action: { contains: query.action, mode: "insensitive" } } : {}),
    ...(query.q
      ? {
          OR: [
            { action: { contains: query.q, mode: "insensitive" } },
            { entityType: { contains: query.q, mode: "insensitive" } },
            { entityId: { contains: query.q, mode: "insensitive" } },
            { user: { name: { contains: query.q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
  try {
    const [items, total] = await Promise.all([
      prisma.activityLog.findMany({
        where,
        skip: query.skip,
        take: query.pageSize,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          metadata: true,
          ipAddress: true,
          createdAt: true,
          user: { select: { id: true, name: true } },
        },
      }),
      prisma.activityLog.count({ where }),
    ]);
    return { items, total };
  } catch {
    return { items: [], total: 0 };
  }
}