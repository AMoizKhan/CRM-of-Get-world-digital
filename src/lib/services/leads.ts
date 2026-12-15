import "server-only";
import { prisma } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { can } from "@/lib/permissions/access";
import { emptyToNull } from "@/lib/utils";
import { asDate, decimalOrNull } from "@/lib/values";
import type { LeadInput } from "@/lib/validation/schemas";
import type { CurrentUser } from "@/types/auth";
import type { Db as Prisma, LeadSource, LeadStatus } from "@/lib/db/types";

function whereFor(query: { q?: string; status?: string }): Prisma.LeadWhereInput {
  return {
    deletedAt: null,
    ...(query.status ? { status: query.status as LeadStatus } : {}),
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: "insensitive" } },
            { company: { contains: query.q, mode: "insensitive" } },
            { email: { contains: query.q, mode: "insensitive" } },
            { phone: { contains: query.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
}

function leadData(input: LeadInput) {
  return {
    name: input.name.trim(),
    company: emptyToNull(input.company),
    email: emptyToNull(input.email),
    phone: emptyToNull(input.phone),
    source: input.source as LeadSource,
    estimatedBudget: decimalOrNull(input.estimatedBudget),
    interestedService: emptyToNull(input.interestedService),
    assignedUserId: emptyToNull(input.assignedUserId),
    nextFollowUp: asDate(input.nextFollowUp),
    notes: emptyToNull(input.notes),
    status: input.status as LeadStatus,
  };
}

export async function listLeads(user: CurrentUser, query: { q?: string; status?: string; skip: number; pageSize: number }) {
  if (!can(user, "leads.read")) throw new Error("You do not have permission to do that.");
  const where = whereFor(query);
  const [items, total] = await Promise.all([
    prisma.lead.findMany({
      where,
      skip: query.skip,
      take: query.pageSize,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        company: true,
        email: true,
        phone: true,
        source: true,
        status: true,
        estimatedBudget: true,
        nextFollowUp: true,
        convertedClientId: true,
        createdAt: true,
        assignedUser: { select: { id: true, name: true } },
      },
    }),
    prisma.lead.count({ where }),
  ]);
  return { items, total };
}

export async function listAllLeads(user: CurrentUser) {
  if (!can(user, "leads.read")) throw new Error("You do not have permission to do that.");
  return prisma.lead.findMany({
    where: { deletedAt: null },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      company: true,
      email: true,
      phone: true,
      source: true,
      status: true,
      estimatedBudget: true,
      nextFollowUp: true,
      notes: true,
      convertedClientId: true,
      createdAt: true,
      assignedUser: { select: { id: true, name: true } },
    },
  });
}

export async function getLead(user: CurrentUser, id: string) {
  if (!can(user, "leads.read")) throw new Error("You do not have permission to do that.");
  return prisma.lead.findFirst({
    where: { id, deletedAt: null },
    include: {
      assignedUser: { select: { id: true, name: true, email: true } },
      convertedClient: { select: { id: true, name: true } },
    },
  });
}

export async function createLead(user: CurrentUser, input: LeadInput) {
  if (!can(user, "leads.create")) throw new Error("You do not have permission to do that.");
  const lead = await prisma.lead.create({ data: leadData(input) });
  await logActivity({
    userId: user.id,
    action: "lead.created",
    entityType: "Lead",
    entityId: lead.id,
    metadata: { name: lead.name },
  });
  return lead;
}

export async function updateLead(user: CurrentUser, id: string, input: LeadInput) {
  if (!can(user, "leads.update")) throw new Error("You do not have permission to do that.");
  const existing = await prisma.lead.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
  if (!existing) throw new Error("Lead not found.");
  const lead = await prisma.lead.update({ where: { id }, data: leadData(input) });
  await logActivity({
    userId: user.id,
    action: "lead.updated",
    entityType: "Lead",
    entityId: id,
    metadata: { name: lead.name },
  });
  return lead;
}

export async function archiveLead(user: CurrentUser, id: string) {
  if (!can(user, "leads.delete")) throw new Error("You do not have permission to do that.");
  const existing = await prisma.lead.findFirst({ where: { id, deletedAt: null }, select: { id: true, name: true } });
  if (!existing) throw new Error("Lead not found.");
  await prisma.lead.update({ where: { id }, data: { deletedAt: new Date() } });
  await logActivity({
    userId: user.id,
    action: "lead.archived",
    entityType: "Lead",
    entityId: id,
    metadata: { name: existing.name },
  });
}

export async function convertLeadToClient(user: CurrentUser, id: string) {
  if (!can(user, "leads.convert")) throw new Error("You do not have permission to do that.");

  const result = await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findFirst({ where: { id, deletedAt: null } });
    if (!lead) throw new Error("Lead not found.");
    if (lead.convertedClientId) {
      throw new Error("This lead was already converted.");
    }
    if (lead.status === "WON") {
      throw new Error("This lead was already converted.");
    }

    const client = await tx.client.create({
      data: {
        name: lead.name,
        companyName: lead.company,
        email: lead.email,
        phone: lead.phone,
        type: "COMPANY",
        status: "PROSPECT",
        managerId: lead.assignedUserId,
        notes: lead.notes,
      },
    });

    await tx.lead.update({
      where: { id },
      data: {
        status: "WON",
        convertedClientId: client.id,
        convertedAt: new Date(),
      },
    });

    return { client, lead };
  });

  await logActivity({
    userId: user.id,
    action: "lead.converted",
    entityType: "Lead",
    entityId: id,
    metadata: { name: result.lead.name, clientId: result.client.id },
  });

  return result.client;
}