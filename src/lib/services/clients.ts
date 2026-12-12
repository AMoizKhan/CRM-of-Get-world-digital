import "server-only";
import { prisma } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { isSheetConfigured, listSheetRecords } from "@/lib/google-sheets";
import { notifyUser } from "@/lib/notifications";
import { can } from "@/lib/permissions/access";
import { emptyToNull } from "@/lib/utils";
import type { ClientInput } from "@/lib/validation/schemas";
import type { CurrentUser } from "@/types/auth";
import type { ClientStatus, Prisma } from "../../../generated/prisma/client";

function whereFor(query: { q?: string; status?: string }): Prisma.ClientWhereInput {
  return {
    deletedAt: null,
    ...(query.status ? { status: query.status as ClientStatus } : {}),
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: "insensitive" } },
            { companyName: { contains: query.q, mode: "insensitive" } },
            { email: { contains: query.q, mode: "insensitive" } },
            { phone: { contains: query.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
}

export async function listClients(user: CurrentUser, query: { q?: string; status?: string; skip: number; pageSize: number }) {
  if (!can(user, "clients.read")) throw new Error("You do not have permission to do that.");
  const where = whereFor(query);
  try {
    const [items, total] = await Promise.all([
      prisma.client.findMany({
        where,
        skip: query.skip,
        take: query.pageSize,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          name: true,
          companyName: true,
          email: true,
          phone: true,
          city: true,
          country: true,
          status: true,
          type: true,
          createdAt: true,
          manager: { select: { id: true, name: true } },
        },
      }),
      prisma.client.count({ where }),
    ]);
    return { items, total };
  } catch {
    if (!isSheetConfigured("clients")) return { items: [], total: 0 };
    const page = Math.floor(query.skip / Math.max(1, query.pageSize)) + 1;
    const sheet = await listSheetRecords("clients", {
      q: query.q,
      status: query.status,
      page,
      pageSize: query.pageSize,
    }).catch(() => ({ items: [], total: 0 }));
    return {
      items: sheet.items.map((r) => ({
        id: r.id,
        name: String(r.name || ""),
        companyName: String(r.companyName || "") || null,
        email: String(r.email || "") || null,
        phone: String(r.phone || "") || null,
        city: String(r.city || "") || null,
        country: String(r.country || "") || null,
        status: (String(r.status || "ACTIVE").toUpperCase() as ClientStatus),
        type: (String(r.type || "COMPANY").toUpperCase() === "INDIVIDUAL" ? "INDIVIDUAL" : "COMPANY") as "INDIVIDUAL" | "COMPANY",
        createdAt: r.createdAt ? new Date(r.createdAt) : new Date(),
        manager: r.managerName ? { id: "", name: String(r.managerName) } : null,
      })),
      total: sheet.total,
    };
  }
}

export async function getClient(user: CurrentUser, id: string) {
  if (!can(user, "clients.read")) throw new Error("You do not have permission to do that.");
  return prisma.client.findFirst({
    where: { id, deletedAt: null },
    include: {
      manager: { select: { id: true, name: true } },
      projects: {
        where: { archivedAt: null },
        orderBy: { createdAt: "desc" },
        take: 8,
        select: { id: true, name: true, code: true, status: true, deadline: true },
      },
      tickets: {
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
        take: 8,
        select: { id: true, number: true, subject: true, status: true, priority: true },
      },
      invoices: {
        orderBy: { issueDate: "desc" },
        take: 8,
        select: { id: true, number: true, status: true, total: true, balanceDue: true, currency: true, dueDate: true },
      },
      payments: {
        orderBy: { paidAt: "desc" },
        take: 8,
        select: { id: true, reference: true, amount: true, status: true, paidAt: true, method: true },
      },
      documents: {
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
        take: 8,
        select: { id: true, originalName: true, category: true, createdAt: true },
      },
    },
  });
}

function clientData(input: ClientInput) {
  return {
    name: input.name.trim(),
    companyName: emptyToNull(input.companyName),
    email: emptyToNull(input.email),
    phone: emptyToNull(input.phone),
    altPhone: emptyToNull(input.altPhone),
    website: emptyToNull(input.website),
    country: emptyToNull(input.country),
    city: emptyToNull(input.city),
    address: emptyToNull(input.address),
    type: input.type,
    status: input.status,
    managerId: emptyToNull(input.managerId),
    notes: emptyToNull(input.notes),
  };
}

export async function createClient(user: CurrentUser, input: ClientInput) {
  if (!can(user, "clients.create")) throw new Error("You do not have permission to do that.");
  const client = await prisma.client.create({ data: clientData(input) });
  await logActivity({ userId: user.id, action: "client.created", entityType: "Client", entityId: client.id, metadata: { name: client.name } });
  if (client.managerId && client.managerId !== user.id) {
    await notifyUser({
      userId: client.managerId,
      type: "NEW_CLIENT",
      title: "Client assigned to you",
      body: client.name,
      link: `/dashboard/clients/${client.id}`,
    });
  }
  return client;
}

export async function updateClient(user: CurrentUser, id: string, input: ClientInput) {
  if (!can(user, "clients.update")) throw new Error("You do not have permission to do that.");
  const existing = await prisma.client.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
  if (!existing) throw new Error("Client not found.");
  const client = await prisma.client.update({ where: { id }, data: clientData(input) });
  await logActivity({ userId: user.id, action: "client.updated", entityType: "Client", entityId: id, metadata: { name: client.name } });
  return client;
}

export async function archiveClient(user: CurrentUser, id: string) {
  if (!can(user, "clients.delete")) throw new Error("You do not have permission to do that.");
  const existing = await prisma.client.findFirst({ where: { id, deletedAt: null }, select: { id: true, name: true } });
  if (!existing) throw new Error("Client not found.");
  await prisma.client.update({
    where: { id },
    data: { deletedAt: new Date(), status: "ARCHIVED" },
  });
  await logActivity({ userId: user.id, action: "client.archived", entityType: "Client", entityId: id, metadata: { name: existing.name } });
}

export async function clientsForExport(user: CurrentUser) {
  if (!can(user, "clients.read")) throw new Error("You do not have permission to do that.");
  return prisma.client.findMany({
    where: { deletedAt: null },
    orderBy: { name: "asc" },
    select: {
      name: true,
      companyName: true,
      email: true,
      phone: true,
      city: true,
      country: true,
      status: true,
      type: true,
      createdAt: true,
    },
  });
}
