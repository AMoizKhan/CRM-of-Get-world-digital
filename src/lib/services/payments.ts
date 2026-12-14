import "server-only";
import { prisma, nextSequence } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { isoDate } from "@/lib/dates";
import { formatMoney, money, moneyString, sumMoney } from "@/lib/money";
import { notifyUser } from "@/lib/notifications";
import { can } from "@/lib/permissions/access";
import { emptyToNull } from "@/lib/utils";
import { asDate } from "@/lib/values";
import type { PaymentInput } from "@/lib/validation/schemas";
import type { CurrentUser } from "@/types/auth";
import type { Db as Prisma, PaymentStatus } from "@/lib/db/types";
import { businessToday, syncInvoiceFromPayments } from "./invoices";

const PAYMENT_STATUSES: PaymentStatus[] = ["PENDING", "COMPLETED", "FAILED", "REFUNDED"];
const SETTLED = new Set<PaymentStatus>(["COMPLETED", "REFUNDED", "FAILED"]);

function assertCan(user: CurrentUser, permission: string) {
  if (!can(user, permission)) throw new Error("You do not have permission to do that.");
}

function isPaymentStatus(value: string): value is PaymentStatus {
  return PAYMENT_STATUSES.includes(value as PaymentStatus);
}

function requiredDate(value: string) {
  const date = asDate(value);
  if (!date) throw new Error("Choose a valid date.");
  return date;
}

function whereFor(query: { q?: string; status?: string }): Prisma.PaymentWhereInput {
  return {
    ...(query.status && isPaymentStatus(query.status) ? { status: query.status } : {}),
    ...(query.q
      ? {
          OR: [
            { reference: { contains: query.q, mode: "insensitive" } },
            { notes: { contains: query.q, mode: "insensitive" } },
            { client: { name: { contains: query.q, mode: "insensitive" } } },
            { invoice: { number: { contains: query.q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
}

async function lockInvoice(tx: Prisma.TransactionClient, invoiceId: string) {
  await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${invoiceId} FOR UPDATE`;
}

async function lockPayment(tx: Prisma.TransactionClient, paymentId: string) {
  await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${paymentId} FOR UPDATE`;
}

function idempotencyConflict(error: unknown) {
  if (!error || typeof error !== "object" || !("code" in error)) return false;
  const code = String(error.code);
  if (code !== "23505" && code !== "P2002") return false;
  const err = error as { constraint?: unknown; detail?: unknown; message?: unknown; meta?: { target?: unknown } };
  const target = err.meta?.target;
  const text = [
    Array.isArray(target) ? target.join(" ") : String(target ?? ""),
    String(err.constraint ?? ""),
    String(err.detail ?? ""),
    String(err.message ?? ""),
  ]
    .join(" ")
    .toLowerCase();
  return text.includes("idempotency");
}

type Party = {
  clientId: string;
  invoiceId: string | null;
  projectId: string | null;
  amount: string;
  status: PaymentStatus;
};

async function loadInvoice(tx: Prisma.TransactionClient, invoiceId: string) {
  await lockInvoice(tx, invoiceId);
  const invoice = await tx.invoice.findUnique({
    where: { id: invoiceId },
    select: { id: true, clientId: true, status: true, total: true, currency: true, number: true },
  });
  if (!invoice) throw new Error("Invoice not found.");
  return invoice;
}

async function assertLinks(tx: Prisma.TransactionClient, input: Party) {
  const client = await tx.client.findFirst({
    where: { id: input.clientId, deletedAt: null },
    select: { id: true, managerId: true, name: true },
  });
  if (!client) throw new Error("Client not found.");
  const invoice = input.invoiceId ? await loadInvoice(tx, input.invoiceId) : null;
  if (invoice && invoice.clientId !== input.clientId) {
    throw new Error("Payment client must match the invoice client.");
  }
  if (input.projectId) {
    const project = await tx.project.findFirst({ where: { id: input.projectId }, select: { id: true, clientId: true } });
    if (!project) throw new Error("Project not found.");
    if (project.clientId !== input.clientId) throw new Error("Project does not belong to this client.");
  }
  return { client, invoice };
}

async function assertCompletedFits(tx: Prisma.TransactionClient, invoiceId: string, paymentId: string | null, amount: string) {
  const invoice = await tx.invoice.findUnique({ where: { id: invoiceId }, select: { total: true } });
  if (!invoice) throw new Error("Invoice not found.");
  const rows = await tx.payment.findMany({
    where: {
      invoiceId,
      status: "COMPLETED",
      ...(paymentId ? { id: { not: paymentId } } : {}),
    },
    select: { amount: true },
  });
  const nextPaid = sumMoney([...rows.map((row) => row.amount.toString()), amount]);
  if (nextPaid.gt(money(invoice.total.toString()))) {
    throw new Error("This payment would exceed the invoice total.");
  }
}

function rejectsCancelled(input: {
  creating: boolean;
  invoiceStatus: string;
  nextStatus: PaymentStatus;
  nextAmount: string;
  nextInvoiceId: string | null;
  previous?: { status: PaymentStatus; amount: string; invoiceId: string | null };
}) {
  if (input.invoiceStatus !== "CANCELLED") return false;
  if (input.creating) return true;
  if (input.nextStatus !== "COMPLETED") return false;
  const previous = input.previous;
  if (!previous || previous.status !== "COMPLETED") return true;
  if (previous.amount !== input.nextAmount) return true;
  if (previous.invoiceId !== input.nextInvoiceId) return true;
  return false;
}

const paymentListSelect = {
  id: true,
  reference: true,
  amount: true,
  method: true,
  status: true,
  paidAt: true,
  client: { select: { id: true, name: true } },
  invoice: { select: { id: true, number: true, currency: true } },
} satisfies Prisma.PaymentSelect;

export async function listPayments(user: CurrentUser, query: { q?: string; status?: string; skip: number; pageSize: number }) {
  assertCan(user, "payments.read");
  const where = whereFor(query);
  const [items, total] = await Promise.all([
    prisma.payment.findMany({
      where,
      skip: query.skip,
      take: query.pageSize,
      orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
      select: paymentListSelect,
    }),
    prisma.payment.count({ where }),
  ]);
  return { items, total };
}

export async function getPayment(user: CurrentUser, id: string) {
  assertCan(user, "payments.read");
  return prisma.payment.findUnique({
    where: { id },
    include: {
      client: { select: { id: true, name: true, companyName: true } },
      invoice: { select: { id: true, number: true, currency: true, status: true, total: true, balanceDue: true } },
      project: { select: { id: true, name: true, code: true } },
      recordedBy: { select: { id: true, name: true } },
      audits: {
        orderBy: { createdAt: "desc" },
        include: { user: { select: { id: true, name: true } } },
      },
    },
  });
}

type Notify = { managerId: string; reference: string; amount: string; currency: string; paymentId: string } | null;

function notifyFor(input: { managerId: string | null; reference: string; amount: string; currency: string; paymentId: string; status: PaymentStatus }): Notify {
  if (input.status !== "COMPLETED" || !input.managerId) return null;
  return {
    managerId: input.managerId,
    reference: input.reference,
    amount: input.amount,
    currency: input.currency,
    paymentId: input.paymentId,
  };
}

async function todayFor(tx: Prisma.TransactionClient) {
  const settings = await tx.companySetting.findUnique({ where: { id: "default" }, select: { timezone: true } });
  return businessToday(settings?.timezone);
}

async function syncIfNeeded(tx: Prisma.TransactionClient, invoiceIds: string[], today: string) {
  const unique = [...new Set(invoiceIds.filter(Boolean))].sort();
  for (const invoiceId of unique) {
    await syncInvoiceFromPayments(tx, invoiceId, today);
  }
}

export async function createPayment(user: CurrentUser, input: PaymentInput) {
  assertCan(user, "payments.create");
  const amount = moneyString(money(input.amount));
  const party: Party = {
    clientId: input.clientId,
    invoiceId: emptyToNull(input.invoiceId),
    projectId: emptyToNull(input.projectId),
    amount,
    status: input.status,
  };

  let outcome: { paymentId: string; duplicate: boolean; notify: Notify };
  try {
    outcome = await prisma.$transaction(async (tx) => {
      const existing = await tx.payment.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (existing) return { paymentId: existing.id, duplicate: true, notify: null };

      const { client, invoice } = await assertLinks(tx, party);
      if (invoice && rejectsCancelled({ creating: true, invoiceStatus: invoice.status, nextStatus: party.status, nextAmount: amount, nextInvoiceId: party.invoiceId })) {
        throw new Error("Cancelled invoices cannot receive payments.");
      }
      if (invoice && party.status === "COMPLETED") {
        await assertCompletedFits(tx, invoice.id, null, amount);
      }

      const reference = await nextSequence(tx, "payment", "PAY");
      const payment = await tx.payment.create({
        data: {
          reference,
          idempotencyKey: input.idempotencyKey,
          clientId: party.clientId,
          invoiceId: party.invoiceId,
          projectId: party.projectId,
          amount,
          method: input.method,
          status: party.status,
          paidAt: requiredDate(input.paidAt),
          notes: emptyToNull(input.notes),
          recordedById: user.id,
        },
      });

      if (invoice && SETTLED.has(party.status)) {
        await syncIfNeeded(tx, [invoice.id], await todayFor(tx));
      }

      return {
        paymentId: payment.id,
        duplicate: false,
        notify: invoice
          ? notifyFor({
              managerId: client.managerId,
              reference: payment.reference,
              amount,
              currency: invoice.currency,
              paymentId: payment.id,
              status: party.status,
            })
          : null,
      };
    });
  } catch (error) {
    if (!idempotencyConflict(error)) throw error;
    const existing = await prisma.payment.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
    if (!existing) throw error;
    outcome = { paymentId: existing.id, duplicate: true, notify: null };
  }

  const payment = await prisma.payment.findUnique({ where: { id: outcome.paymentId } });
  if (!payment) throw new Error("Payment not found.");
  if (!outcome.duplicate) {
    await logActivity({
      userId: user.id,
      action: "payment.recorded",
      entityType: "Payment",
      entityId: payment.id,
      metadata: { reference: payment.reference, amount: moneyString(money(payment.amount.toString())), status: payment.status },
    });
    if (outcome.notify) {
      await notifyUser({
        userId: outcome.notify.managerId,
        type: "PAYMENT_RECEIVED",
        title: "Payment received",
        body: `${outcome.notify.reference} · ${formatMoney(outcome.notify.amount, outcome.notify.currency)}`,
        link: `/dashboard/payments/${outcome.notify.paymentId}`,
        dedupeKey: `payment-${outcome.notify.paymentId}`,
      });
    }
  }
  return payment;
}

export async function updatePayment(user: CurrentUser, id: string, input: PaymentInput) {
  assertCan(user, "payments.update");
  const amount = moneyString(money(input.amount));
  const next = {
    clientId: input.clientId,
    invoiceId: emptyToNull(input.invoiceId),
    projectId: emptyToNull(input.projectId),
    amount,
    method: input.method,
    status: input.status,
    paidAt: input.paidAt,
    notes: emptyToNull(input.notes),
  };

  const outcome = await prisma.$transaction(async (tx) => {
    await lockPayment(tx, id);
    const existing = await tx.payment.findUnique({ where: { id } });
    if (!existing) throw new Error("Payment not found.");

    const previous = {
      clientId: existing.clientId,
      invoiceId: existing.invoiceId,
      projectId: existing.projectId,
      amount: moneyString(money(existing.amount.toString())),
      method: existing.method,
      status: existing.status,
      paidAt: isoDate(existing.paidAt),
      notes: existing.notes,
    };
    const changes: Record<string, { from: string | null; to: string | null }> = {};
    (Object.keys(next) as Array<keyof typeof next>).forEach((field) => {
      const from = previous[field];
      const to = next[field];
      if (from !== to) changes[field] = { from, to };
    });
    if (Object.keys(changes).length === 0) {
      return { paymentId: existing.id, notify: null as Notify, changed: false };
    }

    const invoiceIds = [previous.invoiceId, next.invoiceId].filter((value): value is string => Boolean(value));
    for (const invoiceId of [...new Set(invoiceIds)].sort()) {
      await lockInvoice(tx, invoiceId);
    }

    const party: Party = {
      clientId: next.clientId,
      invoiceId: next.invoiceId,
      projectId: next.projectId,
      amount: next.amount,
      status: next.status,
    };
    const { client, invoice } = await assertLinks(tx, party);
    if (
      invoice &&
      rejectsCancelled({
        creating: false,
        invoiceStatus: invoice.status,
        nextStatus: next.status,
        nextAmount: next.amount,
        nextInvoiceId: next.invoiceId,
        previous: { status: previous.status, amount: previous.amount, invoiceId: previous.invoiceId },
      })
    ) {
      throw new Error("Cancelled invoices cannot receive payments.");
    }

    const completedChanged =
      next.status === "COMPLETED" &&
      (previous.status !== "COMPLETED" || previous.amount !== next.amount || previous.invoiceId !== next.invoiceId);
    if (invoice && completedChanged) {
      await assertCompletedFits(tx, invoice.id, existing.id, next.amount);
    }

    await tx.payment.update({
      where: { id },
      data: {
        clientId: next.clientId,
        invoiceId: next.invoiceId,
        projectId: next.projectId,
        amount: next.amount,
        method: next.method,
        status: next.status,
        paidAt: requiredDate(next.paidAt),
        notes: next.notes,
      },
    });
    await tx.paymentAudit.create({
      data: {
        paymentId: id,
        userId: user.id,
        changes: changes as Prisma.InputJsonValue,
      },
    });

    const touched: string[] = [];
    if (previous.invoiceId && (SETTLED.has(previous.status) || SETTLED.has(next.status))) touched.push(previous.invoiceId);
    if (next.invoiceId && SETTLED.has(next.status)) touched.push(next.invoiceId);
    if (touched.length) await syncIfNeeded(tx, touched, await todayFor(tx));

    const becameCompleted = previous.status !== "COMPLETED" && next.status === "COMPLETED";
    return {
      paymentId: id,
      changed: true,
      notify:
        becameCompleted && invoice
          ? notifyFor({
              managerId: client.managerId,
              reference: existing.reference,
              amount: next.amount,
              currency: invoice.currency,
              paymentId: id,
              status: next.status,
            })
          : null,
    };
  });

  const payment = await prisma.payment.findUnique({ where: { id: outcome.paymentId } });
  if (!payment) throw new Error("Payment not found.");
  if (!outcome.changed) return payment;
  await logActivity({
    userId: user.id,
    action: "payment.updated",
    entityType: "Payment",
    entityId: payment.id,
    metadata: { reference: payment.reference },
  });
  if (outcome.notify) {
    await notifyUser({
      userId: outcome.notify.managerId,
      type: "PAYMENT_RECEIVED",
      title: "Payment received",
      body: `${outcome.notify.reference} · ${formatMoney(outcome.notify.amount, outcome.notify.currency)}`,
      link: `/dashboard/payments/${outcome.notify.paymentId}`,
      dedupeKey: `payment-${outcome.notify.paymentId}`,
    });
  }
  return payment;
}

export async function deletePayment(user: CurrentUser, id: string) {
  assertCan(user, "payments.update");
  const company = await prisma.companySetting.findUnique({ where: { id: "default" }, select: { timezone: true } });
  const today = businessToday(company?.timezone);

  const deleted = await prisma.$transaction(async (tx) => {
    await lockPayment(tx, id);
    const existing = await tx.payment.findUnique({
      where: { id },
      select: { id: true, reference: true, clientId: true, invoiceId: true },
    });
    if (!existing) throw new Error("Payment not found.");
    if (existing.invoiceId) await lockInvoice(tx, existing.invoiceId);
    await tx.paymentAudit.deleteMany({ where: { paymentId: id } });
    await tx.payment.delete({ where: { id } });
    if (existing.invoiceId) {
      await syncInvoiceFromPayments(tx, existing.invoiceId, today);
    }
    return existing;
  });

  await logActivity({
    userId: user.id,
    action: "payment.deleted",
    entityType: "Payment",
    entityId: deleted.id,
    metadata: { reference: deleted.reference },
  });
  return deleted;
}

export async function paymentsForExport(user: CurrentUser) {
  assertCan(user, "payments.read");
  return prisma.payment.findMany({
    orderBy: [{ paidAt: "desc" }, { reference: "asc" }],
    select: {
      reference: true,
      amount: true,
      method: true,
      status: true,
      paidAt: true,
      notes: true,
      client: { select: { name: true } },
      invoice: { select: { number: true, currency: true } },
    },
  });
}
