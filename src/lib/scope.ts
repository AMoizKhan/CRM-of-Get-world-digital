import "server-only";
import type { Prisma } from "../../generated/prisma/client";
import { can } from "@/lib/permissions/access";
import type { CurrentUser } from "@/types/auth";

export function projectWhere(user: CurrentUser, extra: Prisma.ProjectWhereInput = {}): Prisma.ProjectWhereInput {
  if (can(user, "projects.read")) return extra;
  if (can(user, "projects.read.assigned")) {
    return {
      AND: [
        extra,
        { OR: [{ managerId: user.id }, { members: { some: { userId: user.id } } }] },
      ],
    };
  }
  return { AND: [extra, { id: "__none__" }] };
}

export function taskWhere(user: CurrentUser, extra: Prisma.TaskWhereInput = {}): Prisma.TaskWhereInput {
  const base: Prisma.TaskWhereInput = { deletedAt: null, ...extra };
  if (can(user, "tasks.read")) return base;
  if (can(user, "tasks.read.assigned")) {
    return {
      AND: [
        base,
        {
          OR: [
            { assigneeId: user.id },
            { project: { OR: [{ managerId: user.id }, { members: { some: { userId: user.id } } }] } },
          ],
        },
      ],
    };
  }
  return { AND: [base, { id: "__none__" }] };
}

export function ticketWhere(user: CurrentUser, extra: Prisma.TicketWhereInput = {}): Prisma.TicketWhereInput {
  const base: Prisma.TicketWhereInput = { deletedAt: null, ...extra };
  if (can(user, "tickets.read")) return base;
  if (can(user, "tickets.read.assigned")) {
    return {
      AND: [
        base,
        {
          OR: [
            { assigneeId: user.id },
            { project: { OR: [{ managerId: user.id }, { members: { some: { userId: user.id } } }] } },
          ],
        },
      ],
    };
  }
  return { AND: [base, { id: "__none__" }] };
}

export function canReadTask(user: CurrentUser, task: { assigneeId: string | null; project?: { managerId: string | null; members: { userId: string }[] } | null }) {
  if (can(user, "tasks.read")) return true;
  if (!can(user, "tasks.read.assigned")) return false;
  if (task.assigneeId === user.id) return true;
  if (!task.project) return false;
  return task.project.managerId === user.id || task.project.members.some((member) => member.userId === user.id);
}

export function canReadTicket(user: CurrentUser, ticket: { assigneeId: string | null; project?: { managerId: string | null; members: { userId: string }[] } | null }) {
  if (can(user, "tickets.read")) return true;
  if (!can(user, "tickets.read.assigned")) return false;
  if (ticket.assigneeId === user.id) return true;
  if (!ticket.project) return false;
  return ticket.project.managerId === user.id || ticket.project.members.some((member) => member.userId === user.id);
}

export function canReadProject(user: CurrentUser, project: { managerId: string | null; members: { userId: string }[] }) {
  if (can(user, "projects.read")) return true;
  if (!can(user, "projects.read.assigned")) return false;
  return project.managerId === user.id || project.members.some((member) => member.userId === user.id);
}
