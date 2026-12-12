import "server-only";
import { prisma, nextSequence } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { isSheetConfigured, listSheetRecords } from "@/lib/google-sheets";
import { Decimal } from "@/lib/money";
import { notifyUser } from "@/lib/notifications";
import { can } from "@/lib/permissions/access";
import { canReadProject, projectWhere } from "@/lib/scope";
import { emptyToNull } from "@/lib/utils";
import { asDate, decimalOrNull } from "@/lib/values";
import type { MilestoneInput, ProjectCommentInput, ProjectInput } from "@/lib/validation/schemas";
import type { CurrentUser } from "@/types/auth";
import type { Prisma, Priority, ProjectStatus } from "../../../generated/prisma/client";

function canListProjects(user: CurrentUser) {
  return can(user, "projects.read") || can(user, "projects.read.assigned");
}

function listWhere(user: CurrentUser, query: { q?: string; status?: string }): Prisma.ProjectWhereInput {
  const extra: Prisma.ProjectWhereInput = {
    ...(query.status ? {} : { archivedAt: null }),
    ...(query.status ? { status: query.status as ProjectStatus } : {}),
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: "insensitive" } },
            { code: { contains: query.q, mode: "insensitive" } },
            { client: { name: { contains: query.q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
  return projectWhere(user, extra);
}

function projectScalars(input: ProjectInput) {
  return {
    name: input.name.trim(),
    clientId: input.clientId,
    description: emptyToNull(input.description),
    startDate: asDate(input.startDate),
    deadline: asDate(input.deadline),
    estimatedBudget: decimalOrNull(input.estimatedBudget),
    finalAmount: decimalOrNull(input.finalAmount),
    managerId: emptyToNull(input.managerId),
    priority: input.priority as Priority,
    status: input.status as ProjectStatus,
  };
}

async function assertUniqueCode(tx: Prisma.TransactionClient, code: string, excludeId?: string) {
  const existing = await tx.project.findFirst({
    where: { code, ...(excludeId ? { NOT: { id: excludeId } } : {}) },
    select: { id: true },
  });
  if (existing) throw new Error("Project code is already in use.");
}

export async function listProjects(user: CurrentUser, query: { q?: string; status?: string; skip: number; pageSize: number }) {
  if (!canListProjects(user)) throw new Error("You do not have permission to do that.");
  const where = listWhere(user, query);
  try {
    const [items, total] = await Promise.all([
      prisma.project.findMany({
        where,
        skip: query.skip,
        take: query.pageSize,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          name: true,
          code: true,
          status: true,
          priority: true,
          deadline: true,
          estimatedBudget: true,
          archivedAt: true,
          createdAt: true,
          client: { select: { id: true, name: true } },
          manager: { select: { id: true, name: true } },
        },
      }),
      prisma.project.count({ where }),
    ]);
    return { items, total };
  } catch {
    if (!isSheetConfigured("projects")) return { items: [], total: 0 };
    const page = Math.floor(query.skip / Math.max(1, query.pageSize)) + 1;
    const sheet = await listSheetRecords("projects", {
      q: query.q,
      status: query.status,
      page,
      pageSize: query.pageSize,
    }).catch(() => ({ items: [], total: 0 }));
    return {
      items: sheet.items.map((r) => ({
        id: r.id,
        name: String(r.name || ""),
        code: String(r.code || r.id),
        status: (String(r.status || "PLANNING").toUpperCase() as ProjectStatus),
        priority: (String(r.priority || "MEDIUM").toUpperCase() as Priority),
        deadline: r.deadline ? new Date(String(r.deadline)) : null,
        estimatedBudget: r.estimatedBudget ? new Decimal(String(r.estimatedBudget)) : null,
        archivedAt: r.deletedAt ? new Date(r.deletedAt) : null,
        createdAt: r.createdAt ? new Date(r.createdAt) : new Date(),
        client: { id: String(r.clientId || ""), name: String(r.clientName || "—") },
        manager: r.managerName ? { id: "", name: String(r.managerName) } : null,
      })),
      total: sheet.total,
    };
  }
}

const projectDetailInclude = {
  client: { select: { id: true, name: true, companyName: true } },
  manager: { select: { id: true, name: true, email: true } },
  members: {
    orderBy: { createdAt: "asc" as const },
    include: { user: { select: { id: true, name: true, email: true, designation: true } } },
  },
  milestones: { orderBy: { dueDate: "asc" as const } },
  tasks: {
    where: { deletedAt: null },
    orderBy: { createdAt: "desc" as const },
    select: {
      id: true,
      title: true,
      status: true,
      priority: true,
      deadline: true,
      assignee: { select: { id: true, name: true } },
    },
  },
  tickets: {
    where: { deletedAt: null },
    orderBy: { createdAt: "desc" as const },
    select: { id: true, number: true, subject: true, status: true, priority: true, dueDate: true },
  },
  invoices: {
    orderBy: { issueDate: "desc" as const },
    select: { id: true, number: true, status: true, total: true, balanceDue: true, currency: true, dueDate: true },
  },
  payments: {
    orderBy: { paidAt: "desc" as const },
    select: { id: true, reference: true, amount: true, status: true, paidAt: true, method: true },
  },
  documents: {
    where: { deletedAt: null },
    orderBy: { createdAt: "desc" as const },
    select: { id: true, originalName: true, category: true, createdAt: true },
  },
  comments: {
    orderBy: { createdAt: "desc" as const },
    take: 50,
    include: { user: { select: { id: true, name: true } } },
  },
} satisfies Prisma.ProjectInclude;

export async function getProject(user: CurrentUser, id: string) {
  if (!canListProjects(user)) throw new Error("You do not have permission to do that.");
  const project = await prisma.project.findFirst({
    where: projectWhere(user, { id }),
    include: projectDetailInclude,
  });
  if (!project) return null;
  if (!canReadProject(user, { managerId: project.managerId, members: project.members })) return null;
  return project;
}

export async function createProject(user: CurrentUser, input: ProjectInput) {
  if (!can(user, "projects.create")) throw new Error("You do not have permission to do that.");

  const memberIds = [...new Set(input.memberIds.filter(Boolean))];
  const providedCode = emptyToNull(input.code);

  const project = await prisma.$transaction(async (tx) => {
    let code = providedCode;
    if (!code) {
      code = await nextSequence(tx, "project", "GW");
    } else {
      await assertUniqueCode(tx, code);
    }

    const created = await tx.project.create({
      data: {
        ...projectScalars(input),
        code,
        members: memberIds.length
          ? { create: memberIds.map((userId) => ({ userId })) }
          : undefined,
      },
    });
    return created;
  });

  await logActivity({
    userId: user.id,
    action: "project.created",
    entityType: "Project",
    entityId: project.id,
    metadata: { name: project.name, code: project.code },
  });

  for (const userId of memberIds) {
    if (userId !== user.id) {
      await notifyUser({
        userId,
        type: "PROJECT_ASSIGNMENT",
        title: "Added to a project",
        body: project.name,
        link: `/dashboard/projects/${project.id}`,
      });
    }
  }

  return project;
}

export async function updateProject(user: CurrentUser, id: string, input: ProjectInput) {
  if (!can(user, "projects.update")) throw new Error("You do not have permission to do that.");

  const existing = await prisma.project.findFirst({
    where: { id, archivedAt: null },
    select: { id: true, code: true, managerId: true, members: { select: { userId: true } } },
  });
  if (!existing) throw new Error("Project not found.");
  if (!canReadProject(user, existing)) throw new Error("You do not have permission to do that.");

  const memberIds = [...new Set(input.memberIds.filter(Boolean))];
  const previousMemberIds = existing.members.map((member) => member.userId);
  const providedCode = emptyToNull(input.code);

  const project = await prisma.$transaction(async (tx) => {
    let code = providedCode || existing.code;
    if (providedCode && providedCode !== existing.code) {
      await assertUniqueCode(tx, providedCode, id);
      code = providedCode;
    }

    await tx.projectMember.deleteMany({ where: { projectId: id } });
    if (memberIds.length) {
      await tx.projectMember.createMany({
        data: memberIds.map((userId) => ({ projectId: id, userId })),
      });
    }

    return tx.project.update({
      where: { id },
      data: {
        ...projectScalars(input),
        code,
      },
    });
  });

  await logActivity({
    userId: user.id,
    action: "project.updated",
    entityType: "Project",
    entityId: id,
    metadata: { name: project.name, code: project.code },
  });

  const added = memberIds.filter((userId) => !previousMemberIds.includes(userId));
  for (const userId of added) {
    if (userId !== user.id) {
      await notifyUser({
        userId,
        type: "PROJECT_ASSIGNMENT",
        title: "Added to a project",
        body: project.name,
        link: `/dashboard/projects/${project.id}`,
      });
    }
  }

  return project;
}

export async function archiveProject(user: CurrentUser, id: string) {
  if (!can(user, "projects.delete")) throw new Error("You do not have permission to do that.");

  const existing = await prisma.project.findFirst({
    where: { id, archivedAt: null },
    select: { id: true, name: true, code: true, managerId: true, members: { select: { userId: true } } },
  });
  if (!existing) throw new Error("Project not found.");
  if (!canReadProject(user, existing)) throw new Error("You do not have permission to do that.");

  await prisma.project.update({ where: { id }, data: { archivedAt: new Date() } });
  await logActivity({
    userId: user.id,
    action: "project.archived",
    entityType: "Project",
    entityId: id,
    metadata: { name: existing.name, code: existing.code },
  });
}

async function ensureProjectAccess(user: CurrentUser, projectId: string) {
  const project = await prisma.project.findFirst({
    where: projectWhere(user, { id: projectId }),
    select: { id: true, name: true, managerId: true, members: { select: { userId: true } } },
  });
  if (!project || !canReadProject(user, project)) return null;
  return project;
}

export async function addMilestone(user: CurrentUser, input: MilestoneInput) {
  if (!can(user, "projects.update")) throw new Error("You do not have permission to do that.");
  const project = await ensureProjectAccess(user, input.projectId);
  if (!project) throw new Error("Project not found.");

  const milestone = await prisma.projectMilestone.create({
    data: {
      projectId: input.projectId,
      title: input.title.trim(),
      description: emptyToNull(input.description),
      dueDate: asDate(input.dueDate),
      createdById: user.id,
    },
  });

  await logActivity({
    userId: user.id,
    action: "project.milestone_added",
    entityType: "Project",
    entityId: input.projectId,
    metadata: { title: milestone.title },
  });

  return milestone;
}

export async function toggleMilestone(user: CurrentUser, projectId: string, milestoneId: string) {
  if (!can(user, "projects.update")) throw new Error("You do not have permission to do that.");
  const project = await ensureProjectAccess(user, projectId);
  if (!project) throw new Error("Project not found.");

  const milestone = await prisma.projectMilestone.findFirst({
    where: { id: milestoneId, projectId },
    select: { id: true, title: true, completedAt: true },
  });
  if (!milestone) throw new Error("Milestone not found.");

  const completedAt = milestone.completedAt ? null : new Date();
  await prisma.projectMilestone.update({
    where: { id: milestoneId },
    data: { completedAt },
  });

  await logActivity({
    userId: user.id,
    action: completedAt ? "project.milestone_completed" : "project.milestone_reopened",
    entityType: "Project",
    entityId: projectId,
    metadata: { title: milestone.title },
  });
}

export async function addProjectComment(user: CurrentUser, input: ProjectCommentInput) {
  if (!canListProjects(user)) throw new Error("You do not have permission to do that.");
  const project = await ensureProjectAccess(user, input.projectId);
  if (!project) throw new Error("Project not found.");

  return prisma.projectComment.create({
    data: {
      projectId: input.projectId,
      userId: user.id,
      body: input.body.trim(),
    },
  });
}