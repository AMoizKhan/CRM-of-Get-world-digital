import "server-only";
import { prisma, nextSequence } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { isSheetConfigured, listSheetRecords } from "@/lib/google-sheets";
import { Decimal } from "@/lib/money";
import { isoDate, todayIso } from "@/lib/dates";
import { calculateInvoice, deriveInvoiceStatus, money, moneyString, sumMoney, type InvoiceStatusName } from "@/lib/money";
import { can } from "@/lib/permissions/access";
import { emptyToNull } from "@/lib/utils";
import { asDate } from "@/lib/values";
import type { InvoiceInput } from "@/lib/validation/schemas";
import type { CurrentUser } from "@/types/auth";
import type { InvoiceStatus, Prisma } from "../../../generated/prisma/client";

const INVOICE_STATUSES: InvoiceStatus[] = ["DRAFT", "SENT", "PARTIALLY_PAID", "PAID", "OVERDUE", "CANCELLED"];
const EDITABLE = new Set<InvoiceStatus>(["DRAFT", "SENT"]);

function assertCan(user: CurrentUser, permission: string) {
  if (!can(user, permission)) throw new Error("You do not have permission to do that.");
}

export function businessToday(timeZone?: string | null) {
  const zone = timeZone || "UTC";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const year = parts.find((part) => part.type === "year")?.value;
    const month = parts.find((part) => part.type === "month")?.value;
    const day = parts.find((part) => part.type === "day")?.value;
    if (year && month && day) return `${year}-${month}-${day}`;
  } catch {
    return todayIso();
  }
  return todayIso();
}

function requiredDate(value: string) {
  const date = asDate(value);
  if (!date) throw new Error("Choose a valid date.");
  return date;
}

function isInvoiceStatus(value: string): value is InvoiceStatus {
  return INVOICE_STATUSES.includes(value as InvoiceStatus);
}

function whereFor(query: { q?: string; status?: string }): Prisma.InvoiceWhereInput {
  return {
    ...(query.status && isInvoiceStatus(query.status) ? { status: query.status } : {}),
    ...(query.q
      ? {
          OR: [
            { number: { contains: query.q, mode: "insensitive" } },
            { notes: { contains: query.q, mode: "insensitive" } },
            { client: { name: { contains: query.q, mode: "insensitive" } } },
            { client: { companyName: { contains: query.q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
}

function priceInvoice(input: InvoiceInput) {
  if (input.dueDate < input.issueDate) throw new Error("Due date cannot be before the issue date.");
  const calculated = calculateInvoice({
    lines: input.items.map((item) => ({
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
    })),
    discount: input.discount || "0",
    taxRate: input.taxRate || "0",
  });
  if (calculated.lines.some((line) => line.description.length === 0)) {
    throw new Error("Each line needs a description.");
  }
  return calculated;
}

function lineData(lines: ReturnType<typeof priceInvoice>["lines"]) {
  return lines.map((line, position) => ({
    description: line.description,
    quantity: moneyString(line.quantity),
    unitPrice: moneyString(line.unitPrice),
    amount: moneyString(line.amount),
    position,
  }));
}

async function assertClientProject(tx: Prisma.TransactionClient, clientId: string, projectId: string | null) {
  const client = await tx.client.findFirst({ where: { id: clientId, deletedAt: null }, select: { id: true } });
  if (!client) throw new Error("Client not found.");
  if (!projectId) return;
  const project = await tx.project.findFirst({ where: { id: projectId }, select: { id: true, clientId: true } });
  if (!project) throw new Error("Project not found.");
  if (project.clientId !== clientId) throw new Error("Project does not belong to this client.");
}

export async function syncInvoiceFromPayments(
  tx: Prisma.TransactionClient,
  invoiceId: string,
  today: string,
  currentOverride?: InvoiceStatusName,
) {
  const invoice = await tx.invoice.findUnique({ where: { id: invoiceId } });
  if (!invoice) return null;
  const payments = await tx.payment.findMany({
    where: { invoiceId, status: "COMPLETED" },
    select: { amount: true },
  });
  const amountPaid = sumMoney(payments.map((payment) => payment.amount.toString()));
  const total = money(invoice.total.toString());
  const balanceDue = total.minus(amountPaid);
  const status = deriveInvoiceStatus({
    current: currentOverride ?? (invoice.status as InvoiceStatusName),
    total,
    amountPaid,
    dueDate: isoDate(invoice.dueDate),
    today,
  });
  return tx.invoice.update({
    where: { id: invoiceId },
    data: {
      amountPaid: moneyString(amountPaid),
      balanceDue: moneyString(balanceDue),
      status,
    },
  });
}

export async function listInvoices(user: CurrentUser, query: { q?: string; status?: string; skip: number; pageSize: number }) {
  assertCan(user, "invoices.read");
  const where = whereFor(query);
  try {
    const [items, total] = await Promise.all([
      prisma.invoice.findMany({
        where,
        skip: query.skip,
        take: query.pageSize,
        orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
        select: {
          id: true,
          number: true,
          issueDate: true,
          dueDate: true,
          currency: true,
          total: true,
          balanceDue: true,
          status: true,
          client: { select: { id: true, name: true, companyName: true } },
        },
      }),
      prisma.invoice.count({ where }),
    ]);
    return { items, total };
  } catch {
    if (!isSheetConfigured("finance")) return { items: [], total: 0 };
    const page = Math.floor(query.skip / Math.max(1, query.pageSize)) + 1;
    const sheet = await listSheetRecords("finance", {
      q: query.q,
      status: query.status,
      recordType: "INVOICE",
      page,
      pageSize: query.pageSize,
    }).catch(() => ({ items: [], total: 0 }));
    return {
      items: sheet.items.map((r) => ({
        id: r.id,
        number: String(r.reference || r.id),
        issueDate: r.issueDate ? new Date(String(r.issueDate)) : new Date(),
        dueDate: r.dueDate ? new Date(String(r.dueDate)) : new Date(),
        currency: String(r.currency || "USD"),
        total: new Decimal(String(r.amount || "0")),
        balanceDue: new Decimal(String(r.balanceDue || r.amount || "0")),
        status: (String(r.status || "DRAFT").toUpperCase() as InvoiceStatus),
        client: { id: String(r.clientId || ""), name: String(r.clientName || "—"), companyName: null },
      })),
      total: sheet.total,
    };
  }
}

export async function getInvoice(user: CurrentUser, id: string) {
  assertCan(user, "invoices.read");
  return prisma.invoice.findUnique({
    where: { id },
    include: {
      client: {
        select: {
          id: true,
          name: true,
          companyName: true,
          email: true,
          phone: true,
          address: true,
          city: true,
          country: true,
          managerId: true,
        },
      },
      project: { select: { id: true, name: true, code: true } },
      items: { orderBy: { position: "asc" } },
      payments: {
        orderBy: { paidAt: "desc" },
        select: {
          id: true,
          reference: true,
          amount: true,
          method: true,
          status: true,
          paidAt: true,
        },
      },
    },
  });
}

export async function invoiceChoices(user: CurrentUser) {
  assertCan(user, "invoices.read");
  return prisma.invoice.findMany({
    where: { status: { not: "CANCELLED" } },
    orderBy: [{ issueDate: "desc" }],
    select: {
      id: true,
      number: true,
      clientId: true,
      status: true,
      currency: true,
      total: true,
      balanceDue: true,
    },
  });
}

export async function createInvoice(user: CurrentUser, input: InvoiceInput) {
  assertCan(user, "invoices.create");
  const calculated = priceInvoice(input);
  const invoice = await prisma.$transaction(async (tx) => {
    await assertClientProject(tx, input.clientId, emptyToNull(input.projectId));
    const settings = await tx.companySetting.upsert({
      where: { id: "default" },
      update: {},
      create: { id: "default" },
    });
    const number = await nextSequence(tx, "invoice", settings.invoicePrefix || "GWD");
    const today = businessToday(settings.timezone);
    const status = deriveInvoiceStatus({
      current: input.status,
      total: calculated.total,
      amountPaid: money("0"),
      dueDate: input.dueDate,
      today,
    });
    return tx.invoice.create({
      data: {
        number,
        clientId: input.clientId,
        projectId: emptyToNull(input.projectId),
        issueDate: requiredDate(input.issueDate),
        dueDate: requiredDate(input.dueDate),
        currency: settings.currency || "USD",
        discount: moneyString(calculated.discount),
        taxRate: moneyString(calculated.taxRate),
        subtotal: moneyString(calculated.subtotal),
        taxAmount: moneyString(calculated.taxAmount),
        total: moneyString(calculated.total),
        amountPaid: moneyString(money("0")),
        balanceDue: moneyString(calculated.total),
        status,
        notes: emptyToNull(input.notes),
        items: { create: lineData(calculated.lines) },
      },
    });
  });
  await logActivity({
    userId: user.id,
    action: "invoice.created",
    entityType: "Invoice",
    entityId: invoice.id,
    metadata: { number: invoice.number },
  });
  return invoice;
}

export async function updateInvoice(user: CurrentUser, id: string, input: InvoiceInput) {
  assertCan(user, "invoices.update");
  const calculated = priceInvoice(input);
  const invoice = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${id} FOR UPDATE`;
    const existing = await tx.invoice.findUnique({ where: { id } });
    if (!existing) throw new Error("Invoice not found.");
    if (!EDITABLE.has(existing.status)) throw new Error("Only draft and sent invoices can be edited.");
    await assertClientProject(tx, input.clientId, emptyToNull(input.projectId));

    const payments = await tx.payment.findMany({
      where: { invoiceId: id },
      select: { amount: true, status: true, clientId: true },
    });
    if (input.clientId !== existing.clientId && payments.length > 0) {
      throw new Error("Client cannot change after payments are linked to this invoice.");
    }
    const amountPaid = sumMoney(payments.filter((payment) => payment.status === "COMPLETED").map((payment) => payment.amount.toString()));
    if (payments.length > 0 && calculated.total.lt(amountPaid)) {
      throw new Error("Invoice total cannot be less than the amount already paid.");
    }

    const settings = await tx.companySetting.findUnique({ where: { id: "default" }, select: { timezone: true } });
    const today = businessToday(settings?.timezone);
    await tx.invoiceItem.deleteMany({ where: { invoiceId: id } });
    await tx.invoice.update({
      where: { id },
      data: {
        clientId: input.clientId,
        projectId: emptyToNull(input.projectId),
        issueDate: requiredDate(input.issueDate),
        dueDate: requiredDate(input.dueDate),
        discount: moneyString(calculated.discount),
        taxRate: moneyString(calculated.taxRate),
        subtotal: moneyString(calculated.subtotal),
        taxAmount: moneyString(calculated.taxAmount),
        total: moneyString(calculated.total),
        notes: emptyToNull(input.notes),
        items: { create: lineData(calculated.lines) },
      },
    });
    const updated = await syncInvoiceFromPayments(tx, id, today, input.status);
    if (!updated) throw new Error("Invoice not found.");
    return updated;
  });
  await logActivity({
    userId: user.id,
    action: "invoice.updated",
    entityType: "Invoice",
    entityId: invoice.id,
    metadata: { number: invoice.number },
  });
  return invoice;
}

export async function cancelInvoice(user: CurrentUser, id: string) {
  assertCan(user, "invoices.update");
  const existing = await prisma.invoice.findUnique({ where: { id }, select: { id: true, number: true, status: true } });
  if (!existing) throw new Error("Invoice not found.");
  if (existing.status === "CANCELLED") throw new Error("Invoice is already cancelled.");
  const invoice = await prisma.invoice.update({ where: { id }, data: { status: "CANCELLED" } });
  await logActivity({
    userId: user.id,
    action: "invoice.cancelled",
    entityType: "Invoice",
    entityId: id,
    metadata: { number: existing.number },
  });
  return invoice;
}

export async function invoicesForExport(user: CurrentUser) {
  assertCan(user, "invoices.read");
  return prisma.invoice.findMany({
    orderBy: [{ issueDate: "desc" }, { number: "asc" }],
    select: {
      number: true,
      issueDate: true,
      dueDate: true,
      currency: true,
      status: true,
      subtotal: true,
      discount: true,
      taxAmount: true,
      total: true,
      amountPaid: true,
      balanceDue: true,
      client: { select: { name: true } },
    },
  });
}
