import "server-only";
import { prisma } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { can } from "@/lib/permissions/access";
import { projectWhere, taskWhere, ticketWhere } from "@/lib/scope";
import { asDateTime } from "@/lib/values";
import { emptyToNull } from "@/lib/utils";
import type { EventInput } from "@/lib/validation/schemas";
import type { CurrentUser } from "@/types/auth";
import type { CalendarEventType } from "../../../generated/prisma/client";

export type CalendarItem = {
  id: string;
  title: string;
  startAt: Date;
  endAt: Date;
  type: string;
  editable: boolean;
  href?: string;
  source: "event" | "derived";
};

function dayBounds(dateIso: string) {
  const start = new Date(`${dateIso}T00:00:00.000Z`);
  const end = new Date(`${dateIso}T23:59:59.999Z`);
  return { start, end };
}

function monthBounds(dateIso: string) {
  const [y, m] = dateIso.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1));
  const end = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));
  return { start, end };
}

export function rangeForView(view: string, dateIso: string) {
  if (view === "day") return dayBounds(dateIso);
  if (view === "week") {
    const anchor = new Date(`${dateIso}T12:00:00.000Z`);
    const day = anchor.getUTCDay();
    const mondayOffset = day === 0 ? -6 : 1 - day;
    const start = new Date(anchor);
    start.setUTCDate(start.getUTCDate() + mondayOffset);
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 6);
    end.setUTCHours(23, 59, 59, 999);
    return { start, end };
  }
  return monthBounds(dateIso);
}

export async function listCalendarItems(user: CurrentUser, view: string, dateIso: string): Promise<CalendarItem[]> {
  if (!can(user, "calendar.read")) throw new Error("You do not have permission to do that.");
  const { start, end } = rangeForView(view, dateIso);

  try {
    const events = await prisma.calendarEvent.findMany({
    where: {
      startAt: { lte: end },
      endAt: { gte: start },
      OR: [{ ownerId: user.id }, { createdById: user.id }, { ownerId: null }],
    },
    orderBy: { startAt: "asc" },
    select: { id: true, title: true, startAt: true, endAt: true, type: true },
  });

  const items: CalendarItem[] = events.map((event) => ({
    id: event.id,
    title: event.title,
    startAt: event.startAt,
    endAt: event.endAt,
    type: event.type,
    editable: true,
    href: `/dashboard/calendar/${event.id}`,
    source: "event",
  }));

  const dateFilter = { gte: start, lte: end };

  const [projects, tasks, tickets, leads, invoices] = await Promise.all([
    prisma.project.findMany({
      where: projectWhere(user, { deadline: dateFilter, archivedAt: null }),
      select: { id: true, name: true, code: true, deadline: true },
    }),
    prisma.task.findMany({
      where: taskWhere(user, { deadline: dateFilter }),
      select: { id: true, title: true, deadline: true },
    }),
    prisma.ticket.findMany({
      where: ticketWhere(user, { dueDate: dateFilter }),
      select: { id: true, number: true, subject: true, dueDate: true },
    }),
    can(user, "leads.read")
      ? prisma.lead.findMany({
          where: { deletedAt: null, nextFollowUp: dateFilter },
          select: { id: true, name: true, nextFollowUp: true },
        })
      : Promise.resolve([]),
    can(user, "invoices.read")
      ? prisma.invoice.findMany({
          where: { dueDate: dateFilter, status: { notIn: ["PAID", "CANCELLED"] } },
          select: { id: true, number: true, dueDate: true },
        })
      : Promise.resolve([]),
  ]);

  for (const project of projects) {
    if (!project.deadline) continue;
    const day = project.deadline;
    items.push({
      id: `project-${project.id}`,
      title: `${project.code} deadline`,
      startAt: new Date(`${day.toISOString().slice(0, 10)}T09:00:00.000Z`),
      endAt: new Date(`${day.toISOString().slice(0, 10)}T10:00:00.000Z`),
      type: "PROJECT_DEADLINE",
      editable: false,
      href: `/dashboard/projects/${project.id}`,
      source: "derived",
    });
  }
  for (const task of tasks) {
    if (!task.deadline) continue;
    const day = task.deadline;
    items.push({
      id: `task-${task.id}`,
      title: `Task: ${task.title}`,
      startAt: new Date(`${day.toISOString().slice(0, 10)}T09:00:00.000Z`),
      endAt: new Date(`${day.toISOString().slice(0, 10)}T10:00:00.000Z`),
      type: "TASK_DEADLINE",
      editable: false,
      href: `/dashboard/tasks/${task.id}`,
      source: "derived",
    });
  }
  for (const ticket of tickets) {
    if (!ticket.dueDate) continue;
    const day = ticket.dueDate;
    items.push({
      id: `ticket-${ticket.id}`,
      title: `${ticket.number} due`,
      startAt: new Date(`${day.toISOString().slice(0, 10)}T09:00:00.000Z`),
      endAt: new Date(`${day.toISOString().slice(0, 10)}T10:00:00.000Z`),
      type: "TICKET_DUE",
      editable: false,
      href: `/dashboard/tickets/${ticket.id}`,
      source: "derived",
    });
  }
  for (const lead of leads) {
    if (!lead.nextFollowUp) continue;
    const day = lead.nextFollowUp;
    items.push({
      id: `lead-${lead.id}`,
      title: `Follow up: ${lead.name}`,
      startAt: new Date(`${day.toISOString().slice(0, 10)}T09:00:00.000Z`),
      endAt: new Date(`${day.toISOString().slice(0, 10)}T10:00:00.000Z`),
      type: "LEAD_FOLLOW_UP",
      editable: false,
      href: `/dashboard/leads/${lead.id}`,
      source: "derived",
    });
  }
  for (const invoice of invoices) {
    const day = invoice.dueDate;
    items.push({
      id: `invoice-${invoice.id}`,
      title: `Invoice ${invoice.number} due`,
      startAt: new Date(`${day.toISOString().slice(0, 10)}T09:00:00.000Z`),
      endAt: new Date(`${day.toISOString().slice(0, 10)}T10:00:00.000Z`),
      type: "INVOICE_DUE",
      editable: false,
      href: `/dashboard/invoices/${invoice.id}`,
      source: "derived",
    });
  }

    return items.sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  } catch {
    return [];
  }
}

export async function getCalendarEvent(user: CurrentUser, id: string) {
  if (!can(user, "calendar.read")) throw new Error("You do not have permission to do that.");
  return prisma.calendarEvent.findUnique({
    where: { id },
    include: {
      client: { select: { id: true, name: true } },
      project: { select: { id: true, name: true, code: true } },
      owner: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true } },
    },
  });
}

function eventData(input: EventInput) {
  return {
    title: input.title.trim(),
    description: emptyToNull(input.description),
    startAt: asDateTime(input.startAt),
    endAt: asDateTime(input.endAt),
    type: input.type as CalendarEventType,
    clientId: emptyToNull(input.clientId),
    projectId: emptyToNull(input.projectId),
    ownerId: emptyToNull(input.ownerId),
  };
}

export async function createCalendarEvent(user: CurrentUser, input: EventInput) {
  if (!can(user, "calendar.create")) throw new Error("You do not have permission to do that.");
  const data = eventData(input);
  if (data.endAt.getTime() < data.startAt.getTime()) throw new Error("End time must be after start time.");
  const event = await prisma.calendarEvent.create({
    data: { ...data, createdById: user.id },
    select: { id: true, title: true },
  });
  await logActivity({
    userId: user.id,
    action: "calendar.created",
    entityType: "CalendarEvent",
    entityId: event.id,
    metadata: { title: event.title },
  });
  return event;
}

export async function updateCalendarEvent(user: CurrentUser, id: string, input: EventInput) {
  if (!can(user, "calendar.update")) throw new Error("You do not have permission to do that.");
  const existing = await prisma.calendarEvent.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw new Error("Event not found.");
  const data = eventData(input);
  if (data.endAt.getTime() < data.startAt.getTime()) throw new Error("End time must be after start time.");
  const event = await prisma.calendarEvent.update({
    where: { id },
    data,
    select: { id: true, title: true },
  });
  await logActivity({
    userId: user.id,
    action: "calendar.updated",
    entityType: "CalendarEvent",
    entityId: id,
    metadata: { title: event.title },
  });
  return event;
}

export async function deleteCalendarEvent(user: CurrentUser, id: string) {
  if (!can(user, "calendar.update")) throw new Error("You do not have permission to do that.");
  const existing = await prisma.calendarEvent.findUnique({ where: { id }, select: { id: true, title: true } });
  if (!existing) throw new Error("Event not found.");
  await prisma.calendarEvent.delete({ where: { id } });
  await logActivity({
    userId: user.id,
    action: "calendar.deleted",
    entityType: "CalendarEvent",
    entityId: id,
    metadata: { title: existing.title },
  });
}