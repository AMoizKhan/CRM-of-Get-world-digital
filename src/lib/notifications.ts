import "server-only";
import { prisma } from "@/lib/db";
import type { NotificationType } from "@/lib/db/types";

type Prefs = Partial<Record<NotificationType, boolean>>;

export async function notifyUser(input: {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  link?: string;
  dedupeKey?: string;
}) {
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { status: true, deletedAt: true, notificationPrefs: true },
  });
  if (!user || user.deletedAt || user.status !== "ACTIVE") return;
  const prefs = (user.notificationPrefs ?? {}) as Prefs;
  if (prefs[input.type] === false) return;

  if (input.dedupeKey) {
    await prisma.notification.upsert({
      where: { userId_dedupeKey: { userId: input.userId, dedupeKey: input.dedupeKey } },
      update: {},
      create: {
        userId: input.userId,
        type: input.type,
        title: input.title,
        body: input.body,
        link: input.link,
        dedupeKey: input.dedupeKey,
      },
    });
    return;
  }

  await prisma.notification.create({
    data: {
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      link: input.link,
    },
  });
}

const DEADLINE_SYNC_COOLDOWN_MS = 10 * 60 * 1000;
const lastDeadlineSync = new Map<string, number>();

export async function syncDeadlineNotifications(userId: string) {
  const now = Date.now();
  const lastRun = lastDeadlineSync.get(userId) ?? 0;
  if (now - lastRun < DEADLINE_SYNC_COOLDOWN_MS) return;
  lastDeadlineSync.set(userId, now);

  const today = new Date();
  const horizon = new Date(today);
  horizon.setDate(horizon.getDate() + 3);
  const todayIso = today.toISOString().slice(0, 10);
  const horizonIso = horizon.toISOString().slice(0, 10);

  const [tasks, tickets] = await Promise.all([
    prisma.task.findMany({
      where: {
        assigneeId: userId,
        deletedAt: null,
        status: { notIn: ["COMPLETED", "CANCELLED"] },
        deadline: { lte: new Date(`${horizonIso}T00:00:00.000Z`) },
      },
      select: { id: true, title: true, deadline: true },
      take: 20,
    }),
    prisma.ticket.findMany({
      where: {
        assigneeId: userId,
        deletedAt: null,
        status: { notIn: ["RESOLVED", "CLOSED"] },
        dueDate: { lte: new Date(`${horizonIso}T00:00:00.000Z`) },
      },
      select: { id: true, number: true, subject: true, dueDate: true },
      take: 20,
    }),
  ]);

  await Promise.all([
    ...tasks.map((task) => {
      const due = task.deadline?.toISOString().slice(0, 10) ?? "";
      const overdue = due < todayIso;
      return notifyUser({
        userId,
        type: overdue ? "OVERDUE_TASK" : "UPCOMING_DEADLINE",
        title: overdue ? "Overdue task" : "Upcoming task deadline",
        body: task.title,
        link: `/dashboard/tasks/${task.id}`,
        dedupeKey: `task-${task.id}-${due}`,
      });
    }),
    ...tickets.map((ticket) =>
      notifyUser({
        userId,
        type: "UPCOMING_DEADLINE",
        title: `Ticket ${ticket.number} is due`,
        body: ticket.subject,
        link: `/dashboard/tickets/${ticket.id}`,
        dedupeKey: `ticket-due-${ticket.id}-${ticket.dueDate?.toISOString().slice(0, 10) ?? ""}`,
      }),
    ),
  ]);
}
