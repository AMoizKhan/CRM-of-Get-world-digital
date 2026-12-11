import "server-only";
import { prisma } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { notifyUser } from "@/lib/notifications";
import { can, canAny } from "@/lib/permissions/access";
import { canReadTask, taskWhere } from "@/lib/scope";
import { asDate } from "@/lib/values";
import { emptyToNull } from "@/lib/utils";
import type { TaskInput } from "@/lib/validation/schemas";
import type { CurrentUser } from "@/types/auth";
import type { Prisma, TaskStatus } from "../../../generated/prisma/client";

const taskForAccess = {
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

export function canUpdateTask(
  user: CurrentUser,
  task: { assigneeId: string | null; project?: { managerId: string | null; members: { userId: string }[] } | null },
) {
  if (!can(user, "tasks.update")) return false;
  if (can(user, "tasks.read")) return true;
  return task.assigneeId === user.id;
}

function listExtra(query: { q?: string; status?: string; scope?: string }): Prisma.TaskWhereInput {
  const extra: Prisma.TaskWhereInput = {};
  if (query.status) extra.status = query.status as TaskStatus;
  if (query.q) {
    extra.OR = [
      { title: { contains: query.q, mode: "insensitive" } },
      { description: { contains: query.q, mode: "insensitive" } },
    ];
  }
  return extra;
}

export async function listTasks(
  user: CurrentUser,
  query: { q?: string; status?: string; scope?: string; skip: number; pageSize: number },
) {
  if (!canAny(user, ["tasks.read", "tasks.read.assigned"])) {
    throw new Error("You do not have permission to do that.");
  }
  const extra = listExtra(query);
  if (query.scope === "mine") extra.assigneeId = user.id;
  if (query.scope === "overdue") {
    const today = new Date();
    const todayIso = today.toISOString().slice(0, 10);
    extra.deadline = { lt: new Date(`${todayIso}T00:00:00.000Z`) };
    extra.status = { notIn: ["COMPLETED", "CANCELLED"] };
  }
  const where = taskWhere(user, extra);
  try {
    const [items, total] = await Promise.all([
      prisma.task.findMany({
        where,
        skip: query.skip,
        take: query.pageSize,
        orderBy: [{ deadline: "asc" }, { createdAt: "desc" }],
        select: {
          id: true,
          title: true,
          status: true,
          priority: true,
          deadline: true,
          createdAt: true,
          assignee: { select: { id: true, name: true } },
          project: { select: { id: true, name: true, code: true } },
        },
      }),
      prisma.task.count({ where }),
    ]);
    return { items, total };
  } catch {
    return { items: [], total: 0 };
  }
}

export async function getTask(user: CurrentUser, id: string) {
  const task = await prisma.task.findFirst({
    where: { id, deletedAt: null },
    include: {
      assignee: { select: { id: true, name: true, email: true } },
      createdBy: { select: { id: true, name: true } },
      project: { select: { id: true, name: true, code: true, managerId: true, members: { select: { userId: true } } } },
      comments: {
        orderBy: { createdAt: "asc" },
        include: { user: { select: { id: true, name: true } } },
      },
      documents: {
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
        select: { id: true, originalName: true, mimeType: true, size: true, category: true, createdAt: true },
      },
    },
  });
  if (!task) return null;
  if (!canReadTask(user, task)) throw new Error("You do not have permission to do that.");
  return task;
}

function taskData(input: TaskInput) {
  return {
    title: input.title.trim(),
    description: emptyToNull(input.description),
    projectId: emptyToNull(input.projectId),
    assigneeId: emptyToNull(input.assigneeId),
    deadline: asDate(input.deadline),
    priority: input.priority,
    status: input.status,
  };
}

export async function createTask(user: CurrentUser, input: TaskInput) {
  if (!can(user, "tasks.create")) throw new Error("You do not have permission to do that.");
  const task = await prisma.task.create({
    data: {
      ...taskData(input),
      createdById: user.id,
    },
  });
  await logActivity({
    userId: user.id,
    action: "task.created",
    entityType: "Task",
    entityId: task.id,
    metadata: { title: task.title },
  });
  if (task.assigneeId && task.assigneeId !== user.id) {
    await notifyUser({
      userId: task.assigneeId,
      type: "TASK_ASSIGNMENT",
      title: "Task assigned to you",
      body: task.title,
      link: `/dashboard/tasks/${task.id}`,
    });
  }
  return task;
}

export async function updateTask(user: CurrentUser, id: string, input: TaskInput) {
  const existing = await prisma.task.findFirst({
    where: { id, deletedAt: null },
    include: taskForAccess,
  });
  if (!existing) throw new Error("Task not found.");
  if (!canUpdateTask(user, existing)) throw new Error("You do not have permission to do that.");
  const previousAssignee = existing.assigneeId;
  const task = await prisma.task.update({ where: { id }, data: taskData(input) });
  await logActivity({
    userId: user.id,
    action: "task.updated",
    entityType: "Task",
    entityId: id,
    metadata: { title: task.title },
  });
  if (task.assigneeId && task.assigneeId !== user.id && task.assigneeId !== previousAssignee) {
    await notifyUser({
      userId: task.assigneeId,
      type: "TASK_ASSIGNMENT",
      title: "Task assigned to you",
      body: task.title,
      link: `/dashboard/tasks/${task.id}`,
    });
  }
  return task;
}

export async function archiveTask(user: CurrentUser, id: string) {
  if (!can(user, "tasks.delete")) throw new Error("You do not have permission to do that.");
  const existing = await prisma.task.findFirst({
    where: { id, deletedAt: null },
    include: taskForAccess,
  });
  if (!existing) throw new Error("Task not found.");
  if (!canReadTask(user, existing)) throw new Error("You do not have permission to do that.");
  await prisma.task.update({ where: { id }, data: { deletedAt: new Date() } });
  await logActivity({
    userId: user.id,
    action: "task.archived",
    entityType: "Task",
    entityId: id,
    metadata: { title: existing.title },
  });
}

export async function addTaskComment(user: CurrentUser, taskId: string, body: string) {
  const task = await prisma.task.findFirst({
    where: { id: taskId, deletedAt: null },
    include: taskForAccess,
  });
  if (!task) throw new Error("Task not found.");
  if (!canReadTask(user, task)) throw new Error("You do not have permission to do that.");
  const comment = await prisma.taskComment.create({
    data: { taskId, userId: user.id, body },
  });
  await logActivity({
    userId: user.id,
    action: "task.comment",
    entityType: "Task",
    entityId: taskId,
    metadata: { commentId: comment.id },
  });
  return comment;
}