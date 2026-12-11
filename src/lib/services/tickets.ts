import "server-only";
import { prisma, nextSequence } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { notifyUser } from "@/lib/notifications";
import { can, canAny } from "@/lib/permissions/access";
import { canReadTicket, ticketWhere } from "@/lib/scope";
import { asDate } from "@/lib/values";
import { emptyToNull } from "@/lib/utils";
import type { TicketInput } from "@/lib/validation/schemas";
import type { CurrentUser } from "@/types/auth";
import type { Prisma, TicketStatus } from "../../../generated/prisma/client";

const ticketForAccess = {
  project: {
    select: {
      id: true,
      name: true,
      code: true,
      managerId: true,
      members: { select: { userId: true } },
    },
  },
} as const;

function listExtra(query: { q?: string; status?: string }): Prisma.TicketWhereInput {
  const extra: Prisma.TicketWhereInput = {};
  if (query.status) extra.status = query.status as TicketStatus;
  if (query.q) {
    extra.OR = [
      { number: { contains: query.q, mode: "insensitive" } },
      { subject: { contains: query.q, mode: "insensitive" } },
      { description: { contains: query.q, mode: "insensitive" } },
    ];
  }
  return extra;
}

export async function listTickets(
  user: CurrentUser,
  query: { q?: string; status?: string; skip: number; pageSize: number },
) {
  if (!canAny(user, ["tickets.read", "tickets.read.assigned"])) {
    throw new Error("You do not have permission to do that.");
  }
  const where = ticketWhere(user, listExtra(query));
  try {
    const [items, total] = await Promise.all([
      prisma.ticket.findMany({
        where,
        skip: query.skip,
        take: query.pageSize,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          number: true,
          subject: true,
          status: true,
          priority: true,
          dueDate: true,
          createdAt: true,
          assignee: { select: { id: true, name: true } },
          client: { select: { id: true, name: true } },
          project: { select: { id: true, name: true, code: true } },
        },
      }),
      prisma.ticket.count({ where }),
    ]);
    return { items, total };
  } catch {
    return { items: [], total: 0 };
  }
}

export async function getTicket(user: CurrentUser, id: string) {
  const showInternal = can(user, "tickets.internal");
  const ticket = await prisma.ticket.findFirst({
    where: { id, deletedAt: null },
    include: {
      assignee: { select: { id: true, name: true, email: true } },
      createdBy: { select: { id: true, name: true } },
      client: { select: { id: true, name: true, companyName: true } },
      project: { select: { id: true, name: true, code: true, managerId: true, members: { select: { userId: true } } } },
      comments: {
        where: showInternal ? {} : { isInternal: false },
        orderBy: { createdAt: "asc" },
        include: { user: { select: { id: true, name: true } } },
      },
      events: {
        orderBy: { createdAt: "desc" },
        include: { user: { select: { id: true, name: true } } },
      },
      documents: {
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
        select: { id: true, originalName: true, mimeType: true, size: true, category: true, createdAt: true },
      },
    },
  });
  if (!ticket) return null;
  if (!canReadTicket(user, ticket)) throw new Error("You do not have permission to do that.");
  return ticket;
}

function ticketData(input: TicketInput) {
  return {
    subject: input.subject.trim(),
    clientId: emptyToNull(input.clientId),
    projectId: emptyToNull(input.projectId),
    description: input.description.trim(),
    priority: input.priority,
    status: input.status,
    assigneeId: emptyToNull(input.assigneeId),
    dueDate: asDate(input.dueDate),
  };
}

async function notifyAssignee(userId: string, type: "NEW_TICKET" | "TICKET_ASSIGNMENT", ticket: { id: string; number: string; subject: string }) {
  await notifyUser({
    userId,
    type,
    title: type === "NEW_TICKET" ? `New ticket ${ticket.number}` : "Ticket assigned to you",
    body: ticket.subject,
    link: `/dashboard/tickets/${ticket.id}`,
  });
}

export async function createTicket(user: CurrentUser, input: TicketInput) {
  if (!can(user, "tickets.create")) throw new Error("You do not have permission to do that.");
  const ticket = await prisma.$transaction(async (tx) => {
    const number = await nextSequence(tx, "ticket", "TKT");
    return tx.ticket.create({
      data: {
        number,
        ...ticketData(input),
        createdById: user.id,
      },
    });
  });
  await logActivity({
    userId: user.id,
    action: "ticket.created",
    entityType: "Ticket",
    entityId: ticket.id,
    metadata: { number: ticket.number, subject: ticket.subject },
  });
  if (ticket.assigneeId && ticket.assigneeId !== user.id) {
    await notifyAssignee(ticket.assigneeId, "NEW_TICKET", ticket);
    await notifyAssignee(ticket.assigneeId, "TICKET_ASSIGNMENT", ticket);
  }
  return ticket;
}

async function recordTicketEvents(
  ticketId: string,
  userId: string,
  before: { status: string; assigneeId: string | null; priority: string },
  after: { status: string; assigneeId: string | null; priority: string },
) {
  const fields: ("status" | "assigneeId" | "priority")[] = ["status", "assigneeId", "priority"];
  const rows = fields
    .filter((field) => before[field] !== after[field])
    .map((field) => ({
      ticketId,
      userId,
      field,
      oldValue: before[field],
      newValue: after[field],
    }));
  if (rows.length) await prisma.ticketEvent.createMany({ data: rows });
}

export async function updateTicket(user: CurrentUser, id: string, input: TicketInput) {
  if (!can(user, "tickets.update")) throw new Error("You do not have permission to do that.");
  const existing = await prisma.ticket.findFirst({
    where: { id, deletedAt: null },
    include: ticketForAccess,
  });
  if (!existing) throw new Error("Ticket not found.");
  if (!canReadTicket(user, existing)) throw new Error("You do not have permission to do that.");
  if (!can(user, "tickets.read") && existing.assigneeId !== user.id) {
    throw new Error("You can only update tickets assigned to you.");
  }
  const before = {
    status: existing.status,
    assigneeId: existing.assigneeId,
    priority: existing.priority,
  };
  const ticket = await prisma.ticket.update({ where: { id }, data: ticketData(input) });
  await recordTicketEvents(id, user.id, before, {
    status: ticket.status,
    assigneeId: ticket.assigneeId,
    priority: ticket.priority,
  });
  await logActivity({
    userId: user.id,
    action: "ticket.updated",
    entityType: "Ticket",
    entityId: id,
    metadata: { number: ticket.number },
  });
  if (ticket.assigneeId && ticket.assigneeId !== user.id && ticket.assigneeId !== existing.assigneeId) {
    await notifyAssignee(ticket.assigneeId, "TICKET_ASSIGNMENT", ticket);
  }
  return ticket;
}

export async function addTicketComment(
  user: CurrentUser,
  ticketId: string,
  body: string,
  isInternal: boolean,
) {
  if (isInternal && !can(user, "tickets.internal")) {
    throw new Error("You do not have permission to do that.");
  }
  const ticket = await prisma.ticket.findFirst({
    where: { id: ticketId, deletedAt: null },
    include: ticketForAccess,
  });
  if (!ticket) throw new Error("Ticket not found.");
  if (!canReadTicket(user, ticket)) throw new Error("You do not have permission to do that.");
  const comment = await prisma.ticketComment.create({
    data: { ticketId, userId: user.id, body, isInternal },
  });
  await logActivity({
    userId: user.id,
    action: isInternal ? "ticket.comment.internal" : "ticket.comment",
    entityType: "Ticket",
    entityId: ticketId,
    metadata: { commentId: comment.id },
  });
  return comment;
}

export async function archiveTicket(user: CurrentUser, id: string) {
  if (!can(user, "tickets.delete")) throw new Error("You do not have permission to do that.");
  const existing = await prisma.ticket.findFirst({
    where: { id, deletedAt: null },
    include: ticketForAccess,
  });
  if (!existing) throw new Error("Ticket not found.");
  if (!canReadTicket(user, existing)) throw new Error("You do not have permission to do that.");
  await prisma.ticket.update({ where: { id }, data: { deletedAt: new Date() } });
  await logActivity({
    userId: user.id,
    action: "ticket.archived",
    entityType: "Ticket",
    entityId: id,
    metadata: { number: existing.number },
  });
}