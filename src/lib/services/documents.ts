import "server-only";
import { prisma } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { can, canAny } from "@/lib/permissions/access";
import { projectWhere, taskWhere, ticketWhere } from "@/lib/scope";
import type { CurrentUser } from "@/types/auth";
import type { DocumentCategory, Prisma } from "../../../generated/prisma/client";

function scopedDocumentWhere(user: CurrentUser): Prisma.DocumentWhereInput {
  if (can(user, "projects.read") || can(user, "clients.read")) {
    return { deletedAt: null };
  }
  return {
    deletedAt: null,
    OR: [
      { uploadedById: user.id },
      { project: projectWhere(user, {}) },
      { task: taskWhere(user, {}) },
      { ticket: ticketWhere(user, {}) },
    ],
  };
}

export function documentListWhere(
  user: CurrentUser,
  query: { q?: string; category?: string },
): Prisma.DocumentWhereInput {
  if (!can(user, "documents.read")) throw new Error("You do not have permission to do that.");
  const base = scopedDocumentWhere(user);
  return {
    AND: [
      base,
      ...(query.category ? [{ category: query.category as DocumentCategory }] : []),
      ...(query.q
        ? [
            {
              OR: [
                { originalName: { contains: query.q, mode: "insensitive" as const } },
                { client: { name: { contains: query.q, mode: "insensitive" as const } } },
                { project: { name: { contains: query.q, mode: "insensitive" as const } } },
              ],
            },
          ]
        : []),
    ],
  };
}

export async function listDocuments(
  user: CurrentUser,
  query: { q?: string; category?: string; skip: number; pageSize: number },
) {
  const where = documentListWhere(user, query);
  try {
    const [items, total] = await Promise.all([
      prisma.document.findMany({
        where,
        skip: query.skip,
        take: query.pageSize,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          originalName: true,
          category: true,
          mimeType: true,
          size: true,
          createdAt: true,
          uploadedBy: { select: { id: true, name: true } },
          client: { select: { id: true, name: true } },
          project: { select: { id: true, name: true, code: true } },
          task: { select: { id: true, title: true } },
          ticket: { select: { id: true, number: true, subject: true } },
        },
      }),
      prisma.document.count({ where }),
    ]);
    return { items, total };
  } catch {
    return { items: [], total: 0 };
  }
}

export async function canAccessDocument(user: CurrentUser, id: string) {
  if (!can(user, "documents.read")) return false;
  const doc = await prisma.document.findFirst({
    where: { id, deletedAt: null },
    select: {
      uploadedById: true,
      projectId: true,
      taskId: true,
      ticketId: true,
      clientId: true,
      project: { select: { managerId: true, members: { select: { userId: true } } } },
      task: {
        select: {
          assigneeId: true,
          project: { select: { managerId: true, members: { select: { userId: true } } } },
        },
      },
      ticket: {
        select: {
          assigneeId: true,
          project: { select: { managerId: true, members: { select: { userId: true } } } },
        },
      },
    },
  });
  if (!doc) return false;
  if (can(user, "projects.read") || can(user, "clients.read")) return true;
  if (doc.uploadedById === user.id) return true;
  if (doc.projectId && doc.project) {
    const allowed = projectWhere(user, { id: doc.projectId });
    if (!("id" in allowed && allowed.id === "__none__")) return true;
  }
  if (doc.taskId && doc.task) {
    const tw = taskWhere(user, { id: doc.taskId });
    if (!("AND" in tw && Array.isArray(tw.AND) && tw.AND.some((part) => "id" in part && part.id === "__none__"))) {
      return true;
    }
  }
  if (doc.ticketId && doc.ticket) {
    const ticketCheck = await prisma.ticket.findFirst({ where: ticketWhere(user, { id: doc.ticketId }), select: { id: true } });
    if (ticketCheck) return true;
  }
  return false;
}

export async function getDocument(user: CurrentUser, id: string) {
  if (!can(user, "documents.read")) throw new Error("You do not have permission to do that.");
  const allowed = await canAccessDocument(user, id);
  if (!allowed) throw new Error("Document not found.");
  return prisma.document.findFirst({
    where: { id, deletedAt: null },
    select: {
      id: true,
      originalName: true,
      storedName: true,
      mimeType: true,
      size: true,
      category: true,
      createdAt: true,
      uploadedBy: { select: { id: true, name: true } },
      client: { select: { id: true, name: true } },
      project: { select: { id: true, name: true, code: true } },
      task: { select: { id: true, title: true } },
      ticket: { select: { id: true, number: true, subject: true } },
      expense: { select: { id: true, title: true } },
    },
  });
}

export async function createDocument(
  user: CurrentUser,
  data: {
    originalName: string;
    storedName: string;
    mimeType: string;
    size: number;
    category: DocumentCategory;
    clientId?: string | null;
    projectId?: string | null;
    taskId?: string | null;
    ticketId?: string | null;
  },
) {
  if (!can(user, "documents.create")) throw new Error("You do not have permission to do that.");
  const doc = await prisma.document.create({
    data: {
      originalName: data.originalName,
      storedName: data.storedName,
      mimeType: data.mimeType,
      size: data.size,
      category: data.category,
      clientId: data.clientId ?? null,
      projectId: data.projectId ?? null,
      taskId: data.taskId ?? null,
      ticketId: data.ticketId ?? null,
      uploadedById: user.id,
    },
    select: { id: true, originalName: true },
  });
  await logActivity({
    userId: user.id,
    action: "document.created",
    entityType: "Document",
    entityId: doc.id,
    metadata: { name: doc.originalName },
  });
  return doc;
}

export async function archiveDocument(user: CurrentUser, id: string) {
  if (!can(user, "documents.delete")) throw new Error("You do not have permission to do that.");
  const allowed = await canAccessDocument(user, id);
  if (!allowed) throw new Error("Document not found.");
  const existing = await prisma.document.findFirst({ where: { id, deletedAt: null }, select: { id: true, originalName: true } });
  if (!existing) throw new Error("Document not found.");
  await prisma.document.update({ where: { id }, data: { deletedAt: new Date() } });
  await logActivity({
    userId: user.id,
    action: "document.archived",
    entityType: "Document",
    entityId: id,
    metadata: { name: existing.originalName },
  });
}

export async function getDocumentFileMeta(user: CurrentUser, id: string) {
  if (!(await canAccessDocument(user, id))) return null;
  return prisma.document.findFirst({
    where: { id, deletedAt: null },
    select: { storedName: true, mimeType: true, originalName: true },
  });
}