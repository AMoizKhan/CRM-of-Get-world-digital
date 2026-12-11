import "server-only";
import { prisma } from "@/lib/db";
import { can } from "@/lib/permissions/access";
import type { CurrentUser } from "@/types/auth";

export async function listMyNotifications(user: CurrentUser, query: { skip: number; pageSize: number; unreadOnly?: boolean }) {
  if (!can(user, "notifications.read")) throw new Error("You do not have permission to do that.");
  const where = {
    userId: user.id,
    ...(query.unreadOnly ? { readAt: null } : {}),
  };
  try {
    const [items, total, unread] = await Promise.all([
      prisma.notification.findMany({
        where,
        skip: query.skip,
        take: query.pageSize,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          type: true,
          title: true,
          body: true,
          link: true,
          readAt: true,
          createdAt: true,
        },
      }),
      prisma.notification.count({ where }),
      prisma.notification.count({ where: { userId: user.id, readAt: null } }),
    ]);
    return { items, total, unread };
  } catch {
    return { items: [], total: 0, unread: 0 };
  }
}

export async function markNotificationRead(user: CurrentUser, id: string) {
  if (!can(user, "notifications.read")) throw new Error("You do not have permission to do that.");
  const row = await prisma.notification.findFirst({ where: { id, userId: user.id }, select: { id: true } });
  if (!row) throw new Error("Notification not found.");
  await prisma.notification.update({ where: { id }, data: { readAt: new Date() } });
}

export async function markAllNotificationsRead(user: CurrentUser) {
  if (!can(user, "notifications.read")) throw new Error("You do not have permission to do that.");
  await prisma.notification.updateMany({
    where: { userId: user.id, readAt: null },
    data: { readAt: new Date() },
  });
}