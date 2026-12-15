import "server-only";
import { randomUUID } from "crypto";
import { db, nextSequence } from "@/lib/db";
import type {
  ClientStatus,
  ClientType,
  ExpenseCategory,
  InvoiceStatus,
  LeadSource,
  LeadStatus,
  PaymentMethod,
  PaymentStatus,
  Priority,
  ProjectStatus,
} from "@/lib/db/types";
import type { SheetKey } from "./config";
import type { SheetRecord } from "./sync-store";

export function isSupabaseDbConfigured(): boolean {
  return Boolean(
    process.env.DATABASE_URL?.trim() ||
      process.env.POSTGRES_PRISMA_URL?.trim() ||
      process.env.POSTGRES_URL?.trim(),
  );
}

export interface SupabaseSyncApplyResult {
  action: "created" | "updated" | "soft_deleted" | "skipped" | "conflict";
  recordId: string;
  crmUpdatedAt?: string;
  crmData?: Record<string, string>;
  reason?: string;
}

const VALID_CLIENT_TYPES = new Set<ClientType>(["INDIVIDUAL", "COMPANY"]);
const VALID_CLIENT_STATUSES = new Set<ClientStatus>(["ACTIVE", "INACTIVE", "PROSPECT", "ARCHIVED"]);
const VALID_LEAD_SOURCES = new Set<LeadSource>(["WEBSITE", "REFERRAL", "SOCIAL", "EMAIL", "PHONE", "ADVERTISEMENT", "OTHER"]);
const VALID_LEAD_STATUSES = new Set<LeadStatus>(["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL_SENT", "NEGOTIATION", "WON", "LOST"]);
const VALID_PRIORITIES = new Set<Priority>(["LOW", "MEDIUM", "HIGH", "URGENT"]);
const VALID_PROJECT_STATUSES = new Set<ProjectStatus>([
  "PLANNING",
  "NOT_STARTED",
  "IN_PROGRESS",
  "ON_HOLD",
  "REVIEW",
  "COMPLETED",
  "CANCELLED",
]);
const VALID_EXPENSE_CATEGORIES = new Set<ExpenseCategory>([
  "SOFTWARE",
  "HOSTING",
  "MARKETING",
  "SALARIES",
  "OFFICE",
  "HARDWARE",
  "OTHER",
]);
const VALID_PAYMENT_METHODS = new Set<PaymentMethod>([
  "BANK_TRANSFER",
  "CASH",
  "CARD",
  "PAYPAL",
  "STRIPE",
  "OTHER",
]);
const VALID_PAYMENT_STATUSES = new Set<PaymentStatus>(["PENDING", "COMPLETED", "FAILED", "REFUNDED"]);
const VALID_INVOICE_STATUSES = new Set<InvoiceStatus>([
  "DRAFT",
  "SENT",
  "PARTIALLY_PAID",
  "PAID",
  "OVERDUE",
  "CANCELLED",
]);

function str(val: unknown): string {
  if (val === undefined || val === null) return "";
  return String(val).trim();
}

function nullable(val: unknown): string | null {
  const s = str(val);
  return s ? s : null;
}

function parseDateSafe(val: unknown): Date | null {
  const s = str(val);
  if (!s) return null;
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseMoneySafe(val: unknown, fallback = "0.00"): string {
  const s = str(val).replace(/[^0-9.-]/g, "");
  if (!s || Number.isNaN(Number(s))) return fallback;
  return Number(s).toFixed(2);
}

function parseMoneyNullable(val: unknown): string | null {
  const s = str(val).replace(/[^0-9.-]/g, "");
  if (!s || Number.isNaN(Number(s))) return null;
  return Number(s).toFixed(2);
}

function normalizeEnum<T extends string>(raw: unknown, allowed: Set<T>, fallback: T): T {
  const upper = str(raw).toUpperCase().replace(/[\s-]+/g, "_") as T;
  return allowed.has(upper) ? upper : fallback;
}

function isSupabaseNewer(
  existingUpdatedAt: Date | null | undefined,
  incomingUpdatedAt: string | undefined,
  forceOverwrite?: boolean,
): boolean {
  if (forceOverwrite || !existingUpdatedAt || !incomingUpdatedAt) return false;
  const incomingMs = Date.parse(incomingUpdatedAt);
  if (!Number.isFinite(incomingMs)) return false;
  // Treat CRM as newer if its updatedAt is more than 2 seconds ahead of the incoming edit timestamp.
  return existingUpdatedAt.getTime() > incomingMs + 2_000;
}

async function resolveDefaultActorId(): Promise<string> {
  const owner = await db.user.findFirst({
    where: { deletedAt: null, status: "ACTIVE", role: { name: "SUPER_ADMIN" } },
    select: { id: true },
  });
  if (owner) return owner.id;
  const anyActive = await db.user.findFirst({
    where: { deletedAt: null, status: "ACTIVE" },
    select: { id: true },
  });
  if (!anyActive) {
    throw new Error("No active CRM user exists in Supabase to attribute synced finance records.");
  }
  return anyActive.id;
}

async function resolveOrCreateClientId(clientId: string, clientName: string): Promise<string | null> {
  if (clientId) {
    const byId = await db.client.findUnique({ where: { id: clientId }, select: { id: true } });
    if (byId) return byId.id;
  }
  if (clientName) {
    const byName = await db.client.findFirst({
      where: {
        deletedAt: null,
        OR: [
          { name: { equals: clientName } },
          { companyName: { equals: clientName } },
        ],
      },
      select: { id: true },
    });
    if (byName) return byName.id;

    const created = await db.client.create({
      data: {
        name: clientName,
        companyName: clientName,
        type: "COMPANY",
        status: "ACTIVE",
      },
      select: { id: true },
    });
    return created.id;
  }
  return null;
}

async function applyCompanyRecord(
  record: SheetRecord,
  options: { forceOverwrite?: boolean },
): Promise<SupabaseSyncApplyResult> {
  const existing = await db.companySetting.findUnique({ where: { id: "default" } });
  const incomingName = str(record.companyName);
  if (!incomingName) {
    return { action: "skipped", recordId: "default", reason: "Company name is empty." };
  }

  if (existing && isSupabaseNewer(existing.updatedAt, record.updatedAt, options.forceOverwrite)) {
    const same =
      existing.companyName === incomingName &&
      str(existing.email) === str(record.email) &&
      str(existing.phone) === str(record.phone) &&
      str(existing.website) === str(record.website) &&
      str(existing.currency) === (str(record.currency) || existing.currency);
    if (same) return { action: "skipped", recordId: "default" };
    return {
      action: "conflict",
      recordId: "default",
      crmUpdatedAt: existing.updatedAt.toISOString(),
      crmData: {
        id: "default",
        companyName: existing.companyName,
        website: str(existing.website),
        email: str(existing.email),
        phone: str(existing.phone),
        address: str(existing.address),
        invoicePrefix: existing.invoicePrefix,
        currency: existing.currency,
        timezone: existing.timezone,
        taxRate: existing.taxRate.toString(),
        invoiceNotes: str(existing.invoiceNotes),
        status: "ACTIVE",
      },
    };
  }

  const fields = {
    companyName: incomingName,
    website: str(record.website) || existing?.website || "https://getworld.digital",
    email: str(record.email) || existing?.email || "hello@getworld.digital",
    phone: nullable(record.phone),
    address: nullable(record.address),
    invoicePrefix: str(record.invoicePrefix) || existing?.invoicePrefix || "GWD",
    currency: (str(record.currency) || existing?.currency || "USD").toUpperCase(),
    timezone: str(record.timezone) || existing?.timezone || "Asia/Karachi",
    taxRate: parseMoneySafe(record.taxRate, existing?.taxRate.toString() || "0.00"),
    invoiceNotes: nullable(record.invoiceNotes),
  };

  await db.companySetting.upsert({
    where: { id: "default" },
    create: { id: "default", ...fields },
    update: fields,
  });

  return { action: existing ? "updated" : "created", recordId: "default" };
}

async function applyClientRecord(
  record: SheetRecord,
  options: { forceOverwrite?: boolean },
): Promise<SupabaseSyncApplyResult> {
  const incomingName = str(record.name);
  const incomingEmail = nullable(record.email)?.toLowerCase() ?? null;
  const isDeleted = Boolean(str(record.deletedAt)) || str(record.status).toUpperCase() === "ARCHIVED";

  // Deduplicate by exact ID first, then by case-insensitive email.
  let existing = record.id
    ? await db.client.findUnique({ where: { id: record.id } })
    : null;

  if (!existing && incomingEmail) {
    existing = await db.client.findFirst({
      where: { email: { contains: incomingEmail, mode: "insensitive" } },
    });
    if (existing && str(existing.email).toLowerCase() !== incomingEmail) {
      existing = null;
    }
  }

  if (!existing && !incomingName) {
    return { action: "skipped", recordId: record.id, reason: "Client name is required." };
  }

  if (existing) {
    const incomingType = normalizeEnum(record.type, VALID_CLIENT_TYPES, existing.type);
    const incomingStatus: ClientStatus = isDeleted
      ? "ARCHIVED"
      : normalizeEnum(record.status, VALID_CLIENT_STATUSES, existing.status);

    const same =
      existing.name === (incomingName || existing.name) &&
      str(existing.companyName) === str(record.companyName) &&
      str(existing.email).toLowerCase() === (incomingEmail || "") &&
      str(existing.phone) === str(record.phone) &&
      str(existing.city) === str(record.city) &&
      str(existing.country) === str(record.country) &&
      existing.type === incomingType &&
      existing.status === incomingStatus &&
      Boolean(existing.deletedAt) === isDeleted;

    if (same) {
      return { action: "skipped", recordId: existing.id };
    }

    if (isSupabaseNewer(existing.updatedAt, record.updatedAt, options.forceOverwrite)) {
      return {
        action: "conflict",
        recordId: existing.id,
        crmUpdatedAt: existing.updatedAt.toISOString(),
        crmData: {
          id: existing.id,
          name: existing.name,
          companyName: str(existing.companyName),
          email: str(existing.email),
          phone: str(existing.phone),
          altPhone: str(existing.altPhone),
          website: str(existing.website),
          country: str(existing.country),
          city: str(existing.city),
          address: str(existing.address),
          type: existing.type,
          status: existing.status,
          notes: str(existing.notes),
          deletedAt: existing.deletedAt ? existing.deletedAt.toISOString() : "",
        },
      };
    }

    await db.client.update({
      where: { id: existing.id },
      data: {
        name: incomingName || existing.name,
        companyName: nullable(record.companyName),
        email: incomingEmail,
        phone: nullable(record.phone),
        altPhone: nullable(record.altPhone),
        website: nullable(record.website),
        country: nullable(record.country),
        city: nullable(record.city),
        address: nullable(record.address),
        type: incomingType,
        status: incomingStatus,
        notes: nullable(record.notes),
        deletedAt: isDeleted ? parseDateSafe(record.deletedAt) ?? new Date() : null,
      },
    });

    return { action: isDeleted ? "soft_deleted" : "updated", recordId: existing.id };
  }

  const created = await db.client.create({
    data: {
      id: record.id || undefined,
      name: incomingName,
      companyName: nullable(record.companyName),
      email: incomingEmail,
      phone: nullable(record.phone),
      altPhone: nullable(record.altPhone),
      website: nullable(record.website),
      country: nullable(record.country),
      city: nullable(record.city),
      address: nullable(record.address),
      type: normalizeEnum(record.type, VALID_CLIENT_TYPES, "COMPANY"),
      status: isDeleted ? "ARCHIVED" : normalizeEnum(record.status, VALID_CLIENT_STATUSES, "ACTIVE"),
      notes: nullable(record.notes),
      deletedAt: isDeleted ? parseDateSafe(record.deletedAt) ?? new Date() : null,
    },
    select: { id: true },
  });

  return { action: isDeleted ? "soft_deleted" : "created", recordId: created.id };
}

async function applyProjectRecord(
  record: SheetRecord,
  options: { forceOverwrite?: boolean },
): Promise<SupabaseSyncApplyResult> {
  const incomingName = str(record.name);
  const incomingCode = str(record.code).toUpperCase();
  const isDeleted = Boolean(str(record.deletedAt)) || str(record.status).toUpperCase() === "ARCHIVED";

  let existing = record.id ? await db.project.findUnique({ where: { id: record.id } }) : null;
  if (!existing && incomingCode) {
    existing = await db.project.findUnique({ where: { code: incomingCode } });
  }

  if (!existing && !incomingName) {
    return { action: "skipped", recordId: record.id, reason: "Project name is required." };
  }

  if (existing) {
    const incomingPriority = normalizeEnum(record.priority, VALID_PRIORITIES, existing.priority);
    const incomingStatus = normalizeEnum(record.status, VALID_PROJECT_STATUSES, existing.status);

    const same =
      existing.name === (incomingName || existing.name) &&
      existing.priority === incomingPriority &&
      existing.status === incomingStatus &&
      str(existing.description) === str(record.description) &&
      Boolean(existing.archivedAt) === isDeleted;

    if (same) return { action: "skipped", recordId: existing.id };

    if (isSupabaseNewer(existing.updatedAt, record.updatedAt, options.forceOverwrite)) {
      return {
        action: "conflict",
        recordId: existing.id,
        crmUpdatedAt: existing.updatedAt.toISOString(),
        crmData: {
          id: existing.id,
          code: existing.code,
          name: existing.name,
          clientId: existing.clientId,
          description: str(existing.description),
          startDate: existing.startDate ? existing.startDate.toISOString() : "",
          deadline: existing.deadline ? existing.deadline.toISOString() : "",
          estimatedBudget: existing.estimatedBudget ? existing.estimatedBudget.toString() : "",
          finalAmount: existing.finalAmount ? existing.finalAmount.toString() : "",
          priority: existing.priority,
          status: existing.status,
          deletedAt: existing.archivedAt ? existing.archivedAt.toISOString() : "",
        },
      };
    }

    const resolvedClientId =
      (await resolveOrCreateClientId(str(record.clientId), str(record.clientName))) ?? existing.clientId;

    await db.project.update({
      where: { id: existing.id },
      data: {
        name: incomingName || existing.name,
        clientId: resolvedClientId,
        description: nullable(record.description),
        startDate: parseDateSafe(record.startDate),
        deadline: parseDateSafe(record.deadline),
        estimatedBudget: parseMoneyNullable(record.estimatedBudget),
        finalAmount: parseMoneyNullable(record.finalAmount),
        priority: incomingPriority,
        status: incomingStatus,
        archivedAt: isDeleted ? parseDateSafe(record.deletedAt) ?? new Date() : null,
      },
    });

    return { action: isDeleted ? "soft_deleted" : "updated", recordId: existing.id };
  }

  const clientId = await resolveOrCreateClientId(str(record.clientId), str(record.clientName));
  if (!clientId) {
    return {
      action: "skipped",
      recordId: record.id,
      reason: "Project requires a valid clientId or clientName to sync into Supabase.",
    };
  }

  const code = incomingCode || (await nextSequence(db, "project", "GW"));
  const created = await db.project.create({
    data: {
      id: record.id || undefined,
      code,
      name: incomingName,
      clientId,
      description: nullable(record.description),
      startDate: parseDateSafe(record.startDate),
      deadline: parseDateSafe(record.deadline),
      estimatedBudget: parseMoneyNullable(record.estimatedBudget),
      finalAmount: parseMoneyNullable(record.finalAmount),
      priority: normalizeEnum(record.priority, VALID_PRIORITIES, "MEDIUM"),
      status: normalizeEnum(record.status, VALID_PROJECT_STATUSES, "PLANNING"),
      archivedAt: isDeleted ? parseDateSafe(record.deletedAt) ?? new Date() : null,
    },
    select: { id: true },
  });

  return { action: isDeleted ? "soft_deleted" : "created", recordId: created.id };
}

async function applyFinanceRecord(
  record: SheetRecord,
  options: { forceOverwrite?: boolean },
): Promise<SupabaseSyncApplyResult> {
  const recordType = str(record.recordType).toUpperCase() || "EXPENSE";
  const isDeleted = Boolean(str(record.deletedAt)) || str(record.status).toUpperCase() === "ARCHIVED";

  if (recordType === "EXPENSE") {
    const existing = record.id ? await db.expense.findUnique({ where: { id: record.id } }) : null;
    const title = str(record.title) || str(record.reference) || "Synced Expense";
    const category = normalizeEnum(record.category, VALID_EXPENSE_CATEGORIES, existing?.category ?? "OTHER");
    const method = normalizeEnum(record.method, VALID_PAYMENT_METHODS, existing?.method ?? "BANK_TRANSFER");
    const amount = parseMoneySafe(record.amount, existing?.amount.toString() || "0.00");
    const date = parseDateSafe(record.issueDate) || parseDateSafe(record.paidAt) || existing?.date || new Date();

    if (existing) {
      if (isSupabaseNewer(existing.updatedAt, record.updatedAt, options.forceOverwrite)) {
        return {
          action: "conflict",
          recordId: existing.id,
          crmUpdatedAt: existing.updatedAt.toISOString(),
          crmData: {
            id: existing.id,
            recordType: "EXPENSE",
            reference: existing.id,
            title: existing.title,
            category: existing.category,
            method: existing.method,
            amount: existing.amount.toString(),
            issueDate: existing.date.toISOString(),
            status: existing.archivedAt ? "ARCHIVED" : "ACTIVE",
            notes: str(existing.description),
            deletedAt: existing.archivedAt ? existing.archivedAt.toISOString() : "",
          },
        };
      }

      await db.expense.update({
        where: { id: existing.id },
        data: {
          title,
          category,
          method,
          amount,
          date,
          description: nullable(record.notes),
          archivedAt: isDeleted ? parseDateSafe(record.deletedAt) ?? new Date() : null,
        },
      });
      return { action: isDeleted ? "soft_deleted" : "updated", recordId: existing.id };
    }

    const createdById = await resolveDefaultActorId();
    const created = await db.expense.create({
      data: {
        id: record.id || undefined,
        title,
        category,
        method,
        amount,
        date,
        description: nullable(record.notes),
        createdById,
        archivedAt: isDeleted ? parseDateSafe(record.deletedAt) ?? new Date() : null,
      },
      select: { id: true },
    });
    return { action: isDeleted ? "soft_deleted" : "created", recordId: created.id };
  }

  if (recordType === "INVOICE") {
    const number = str(record.reference);
    let existing = record.id ? await db.invoice.findUnique({ where: { id: record.id } }) : null;
    if (!existing && number) {
      existing = await db.invoice.findUnique({ where: { number } });
    }

    if (existing) {
      if (isSupabaseNewer(existing.updatedAt, record.updatedAt, options.forceOverwrite)) {
        return {
          action: "conflict",
          recordId: existing.id,
          crmUpdatedAt: existing.updatedAt.toISOString(),
          crmData: {
            id: existing.id,
            recordType: "INVOICE",
            reference: existing.number,
            clientId: existing.clientId,
            projectId: str(existing.projectId),
            currency: existing.currency,
            amount: existing.total.toString(),
            amountPaid: existing.amountPaid.toString(),
            balanceDue: existing.balanceDue.toString(),
            issueDate: existing.issueDate.toISOString(),
            dueDate: existing.dueDate.toISOString(),
            status: existing.status,
            notes: str(existing.notes),
          },
        };
      }

      const nextStatus: InvoiceStatus = isDeleted
        ? "CANCELLED"
        : normalizeEnum(record.status, VALID_INVOICE_STATUSES, existing.status);

      await db.invoice.update({
        where: { id: existing.id },
        data: {
          status: nextStatus,
          notes: nullable(record.notes),
          dueDate: parseDateSafe(record.dueDate) ?? existing.dueDate,
        },
      });
      return { action: isDeleted ? "soft_deleted" : "updated", recordId: existing.id };
    }

    const clientId = await resolveOrCreateClientId(str(record.clientId), str(record.clientName));
    if (!clientId) {
      return { action: "skipped", recordId: record.id, reason: "Invoice requires a valid clientId or clientName." };
    }
    const total = parseMoneySafe(record.amount, "0.00");
    const amountPaid = parseMoneySafe(record.amountPaid, "0.00");
    const balanceDue = parseMoneySafe(record.balanceDue, total);
    const invNumber = number || (await nextSequence(db, "invoice", "GWD"));
    const issueDate = parseDateSafe(record.issueDate) ?? new Date();
    const dueDate = parseDateSafe(record.dueDate) ?? issueDate;
    const created = await db.invoice.create({
      data: {
        id: record.id || undefined,
        number: invNumber,
        clientId,
        projectId: nullable(record.projectId),
        issueDate,
        dueDate,
        currency: (str(record.currency) || "USD").toUpperCase(),
        subtotal: total,
        taxAmount: "0.00",
        total,
        amountPaid,
        balanceDue,
        status: isDeleted ? "CANCELLED" : normalizeEnum(record.status, VALID_INVOICE_STATUSES, "DRAFT"),
        notes: nullable(record.notes),
      },
      select: { id: true },
    });
    return { action: isDeleted ? "soft_deleted" : "created", recordId: created.id };
  }

  if (recordType === "PAYMENT") {
    const reference = str(record.reference);
    let existing = record.id ? await db.payment.findUnique({ where: { id: record.id } }) : null;
    if (!existing && reference) {
      existing = await db.payment.findUnique({ where: { reference } });
    }

    if (existing) {
      if (isSupabaseNewer(existing.updatedAt, record.updatedAt, options.forceOverwrite)) {
        return {
          action: "conflict",
          recordId: existing.id,
          crmUpdatedAt: existing.updatedAt.toISOString(),
          crmData: {
            id: existing.id,
            recordType: "PAYMENT",
            reference: existing.reference,
            clientId: existing.clientId,
            projectId: str(existing.projectId),
            method: existing.method,
            amount: existing.amount.toString(),
            paidAt: existing.paidAt.toISOString(),
            status: existing.status,
            notes: str(existing.notes),
          },
        };
      }

      const nextStatus: PaymentStatus = isDeleted
        ? "REFUNDED"
        : normalizeEnum(record.status, VALID_PAYMENT_STATUSES, existing.status);

      await db.payment.update({
        where: { id: existing.id },
        data: {
          status: nextStatus,
          method: normalizeEnum(record.method, VALID_PAYMENT_METHODS, existing.method),
          notes: nullable(record.notes),
        },
      });
      return { action: isDeleted ? "soft_deleted" : "updated", recordId: existing.id };
    }

    const clientId = await resolveOrCreateClientId(str(record.clientId), str(record.clientName));
    if (!clientId) {
      return { action: "skipped", recordId: record.id, reason: "Payment requires a valid clientId or clientName." };
    }
    const recordedById = await resolveDefaultActorId();
    const ref = reference || (await nextSequence(db, "payment", "PAY"));
    const created = await db.payment.create({
      data: {
        id: record.id || undefined,
        reference: ref,
        idempotencyKey: `sheet_${record.id || randomUUID()}`,
        clientId,
        projectId: nullable(record.projectId),
        amount: parseMoneySafe(record.amount, "0.00"),
        method: normalizeEnum(record.method, VALID_PAYMENT_METHODS, "BANK_TRANSFER"),
        status: isDeleted ? "REFUNDED" : normalizeEnum(record.status, VALID_PAYMENT_STATUSES, "COMPLETED"),
        paidAt: parseDateSafe(record.paidAt) ?? new Date(),
        notes: nullable(record.notes),
        recordedById,
      },
      select: { id: true },
    });
    return { action: isDeleted ? "soft_deleted" : "created", recordId: created.id };
  }

  return { action: "skipped", recordId: record.id, reason: `Unsupported finance recordType "${recordType}".` };
}

function parseBool(val: unknown, fallback: boolean): boolean {
  const s = str(val).toLowerCase();
  if (!s) return fallback;
  if (["true", "yes", "1", "y"].includes(s)) return true;
  if (["false", "no", "0", "n"].includes(s)) return false;
  return fallback;
}

async function applyOutreachRecord(
  record: SheetRecord,
  options: { forceOverwrite?: boolean },
): Promise<SupabaseSyncApplyResult> {
  let clientId = str(record.clientId);
  if (clientId) {
    const check = await db.client.findUnique({ where: { id: clientId }, select: { id: true } });
    if (!check) clientId = "";
  }
  if (!clientId && str(record.clientEmail)) {
    const email = str(record.clientEmail).toLowerCase();
    const byEmail = await db.client.findFirst({
      where: { email: { contains: email, mode: "insensitive" } },
      select: { id: true, email: true },
    });
    if (byEmail && str(byEmail.email).toLowerCase() === email) {
      clientId = byEmail.id;
    }
  }
  if (!clientId) {
    return { action: "skipped", recordId: record.id, reason: "Outreach row requires a matching clientId or clientEmail." };
  }

  const existing = await db.outreachEnrollment.findUnique({ where: { clientId } });
  const isDeleted = Boolean(str(record.deletedAt)) || str(record.status).toUpperCase() === "ARCHIVED";

  if (existing && isSupabaseNewer(existing.updatedAt, record.updatedAt, options.forceOverwrite)) {
    return {
      action: "conflict",
      recordId: existing.id,
      crmUpdatedAt: existing.updatedAt.toISOString(),
      crmData: {
        id: existing.id,
        clientId: str(existing.clientId),
        eligible: String(existing.eligible),
        optedOut: String(existing.optedOut),
        replied: String(existing.replied),
        dailyStatus: existing.dailyStatus,
        followUpDueAt: existing.followUpDueAt ? existing.followUpDueAt.toISOString() : "",
        followUpStatus: existing.followUpStatus,
        notes: str(existing.notes),
      },
    };
  }

  const eligible = isDeleted ? false : parseBool(record.eligible, existing?.eligible ?? true);
  const optedOut = parseBool(record.optedOut, existing?.optedOut ?? false);
  const replied = parseBool(record.replied, existing?.replied ?? false);
  const followUpDueAt = parseDateSafe(record.followUpDueAt) ?? existing?.followUpDueAt ?? null;

  let dailyStatus = existing?.dailyStatus ?? "PENDING";
  if (optedOut && dailyStatus === "PENDING") dailyStatus = "OPTED_OUT";

  let followUpStatus = existing?.followUpStatus ?? "NOT_SCHEDULED";
  if (optedOut && (followUpStatus === "SCHEDULED" || followUpStatus === "NOT_SCHEDULED")) {
    followUpStatus = "STOPPED_OPTED_OUT";
  } else if (replied && (followUpStatus === "SCHEDULED" || followUpStatus === "NOT_SCHEDULED")) {
    followUpStatus = "STOPPED_REPLIED";
  }

  const now = new Date();
  if (existing) {
    await db.outreachEnrollment.update({
      where: { id: existing.id },
      data: {
        eligible,
        optedOut,
        optedOutAt: optedOut ? existing.optedOutAt ?? now : null,
        replied,
        repliedAt: replied ? existing.repliedAt ?? now : null,
        dailyStatus,
        followUpDueAt,
        followUpStatus,
        notes: nullable(record.notes),
      },
    });
    return { action: isDeleted ? "soft_deleted" : "updated", recordId: existing.id };
  }

  const created = await db.outreachEnrollment.create({
    data: {
      id: record.id || undefined,
      clientId,
      eligible,
      optedOut,
      optedOutAt: optedOut ? now : null,
      replied,
      repliedAt: replied ? now : null,
      dailyStatus,
      followUpDueAt,
      followUpStatus,
      notes: nullable(record.notes),
    },
    select: { id: true },
  });
  return { action: "created", recordId: created.id };
}

async function applyLeadRecord(
  record: SheetRecord,
  options: { forceOverwrite?: boolean },
): Promise<SupabaseSyncApplyResult> {
  const incomingName = str(record.name);
  const incomingEmail = nullable(record.email)?.toLowerCase() ?? null;
  const isDeleted = Boolean(str(record.deletedAt)) || str(record.status).toUpperCase() === "ARCHIVED";

  let existing = record.id ? await db.lead.findUnique({ where: { id: record.id } }) : null;
  if (!existing && incomingEmail) {
    existing = await db.lead.findFirst({
      where: { email: { contains: incomingEmail, mode: "insensitive" } },
    });
    if (existing && str(existing.email).toLowerCase() !== incomingEmail) {
      existing = null;
    }
  }

  if (!existing && !incomingName) {
    return { action: "skipped", recordId: record.id, reason: "Lead name is required." };
  }

  if (existing) {
    const incomingSource = normalizeEnum(record.source, VALID_LEAD_SOURCES, existing.source);
    const incomingStatus = normalizeEnum(record.status, VALID_LEAD_STATUSES, existing.status);

    if (isSupabaseNewer(existing.updatedAt, record.updatedAt, options.forceOverwrite)) {
      return {
        action: "conflict",
        recordId: existing.id,
        crmUpdatedAt: existing.updatedAt.toISOString(),
        crmData: {
          id: existing.id,
          name: existing.name,
          company: str(existing.company),
          email: str(existing.email),
          phone: str(existing.phone),
          source: existing.source,
          estimatedBudget: existing.estimatedBudget ? existing.estimatedBudget.toString() : "",
          interestedService: str(existing.interestedService),
          nextFollowUp: existing.nextFollowUp ? existing.nextFollowUp.toISOString().slice(0, 10) : "",
          status: existing.status,
          notes: str(existing.notes),
          deletedAt: existing.deletedAt ? existing.deletedAt.toISOString() : "",
        },
      };
    }

    await db.lead.update({
      where: { id: existing.id },
      data: {
        name: incomingName || existing.name,
        company: nullable(record.company),
        email: incomingEmail,
        phone: nullable(record.phone),
        source: incomingSource,
        estimatedBudget: parseMoneyNullable(record.estimatedBudget),
        interestedService: nullable(record.interestedService),
        nextFollowUp: parseDateSafe(record.nextFollowUp),
        status: incomingStatus,
        notes: nullable(record.notes),
        deletedAt: isDeleted ? parseDateSafe(record.deletedAt) ?? new Date() : null,
      },
    });
    return { action: isDeleted ? "soft_deleted" : "updated", recordId: existing.id };
  }

  const created = await db.lead.create({
    data: {
      id: record.id || undefined,
      name: incomingName,
      company: nullable(record.company),
      email: incomingEmail,
      phone: nullable(record.phone),
      source: normalizeEnum(record.source, VALID_LEAD_SOURCES, "OTHER"),
      estimatedBudget: parseMoneyNullable(record.estimatedBudget),
      interestedService: nullable(record.interestedService),
      nextFollowUp: parseDateSafe(record.nextFollowUp),
      status: normalizeEnum(record.status, VALID_LEAD_STATUSES, "NEW"),
      notes: nullable(record.notes),
      deletedAt: isDeleted ? parseDateSafe(record.deletedAt) ?? new Date() : null,
    },
    select: { id: true },
  });
  return { action: isDeleted ? "soft_deleted" : "created", recordId: created.id };
}

async function applyUserRecord(
  record: SheetRecord,
  options: { forceOverwrite?: boolean },
): Promise<SupabaseSyncApplyResult> {
  // For security, spreadsheet edits can update contact metadata on existing users only — never escalate roles or create passwords.
  const email = nullable(record.email)?.toLowerCase() ?? null;
  let existing = record.id ? await db.user.findUnique({ where: { id: record.id } }) : null;
  if (!existing && email) {
    existing = await db.user.findUnique({ where: { email } });
  }
  if (!existing) {
    return { action: "skipped", recordId: record.id, reason: "Create new CRM users inside User Management so passwords and roles are securely assigned." };
  }
  if (isSupabaseNewer(existing.updatedAt, record.updatedAt, options.forceOverwrite)) {
    return {
      action: "conflict",
      recordId: existing.id,
      crmUpdatedAt: existing.updatedAt.toISOString(),
      crmData: {
        id: existing.id,
        name: existing.name,
        email: existing.email,
        phone: str(existing.phone),
        designation: str(existing.designation),
        department: str(existing.department),
        status: existing.status,
      },
    };
  }
  await db.user.update({
    where: { id: existing.id },
    data: {
      name: str(record.name) || existing.name,
      phone: nullable(record.phone),
      designation: nullable(record.designation),
      department: nullable(record.department),
    },
  });
  return { action: "updated", recordId: existing.id };
}

export async function loadExistingFieldFingerprints(
  sheetKey: SheetKey,
): Promise<Map<string, string> | null> {
  if (!isSupabaseDbConfigured()) return null;

  if (sheetKey === "leads") {
    const leads = await db.lead.findMany({
      select: {
        id: true,
        name: true,
        company: true,
        email: true,
        phone: true,
        source: true,
        estimatedBudget: true,
        interestedService: true,
        nextFollowUp: true,
        status: true,
        notes: true,
        deletedAt: true,
      },
    });
    const map = new Map<string, string>();
    for (const l of leads) {
      const fp = JSON.stringify([
        str(l.name),
        str(l.company),
        str(l.email).toLowerCase(),
        str(l.phone),
        l.source,
        l.estimatedBudget ? Number(l.estimatedBudget.toString()).toFixed(2) : "",
        str(l.interestedService),
        l.nextFollowUp ? l.nextFollowUp.toISOString().slice(0, 10) : "",
        l.status,
        str(l.notes),
        l.deletedAt ? "1" : "0",
      ]);
      map.set(l.id, fp);
    }
    return map;
  }

  if (sheetKey === "clients") {
    const clients = await db.client.findMany({
      select: {
        id: true,
        name: true,
        companyName: true,
        email: true,
        phone: true,
        altPhone: true,
        website: true,
        country: true,
        city: true,
        address: true,
        type: true,
        status: true,
        notes: true,
        deletedAt: true,
      },
    });
    const map = new Map<string, string>();
    for (const c of clients) {
      const fp = JSON.stringify([
        str(c.name),
        str(c.companyName),
        str(c.email).toLowerCase(),
        str(c.phone),
        str(c.altPhone),
        str(c.website),
        str(c.country),
        str(c.city),
        str(c.address),
        c.type,
        c.status,
        str(c.notes),
        c.deletedAt ? "1" : "0",
      ]);
      map.set(c.id, fp);
    }
    return map;
  }

  if (sheetKey === "users") {
    const users = await db.user.findMany({
      select: { id: true, name: true, phone: true, designation: true, department: true },
    });
    const map = new Map<string, string>();
    for (const u of users) {
      map.set(
        u.id,
        JSON.stringify([str(u.name), str(u.phone), str(u.designation), str(u.department)]),
      );
    }
    return map;
  }

  return null;
}

export function computeIncomingRecordFingerprint(sheetKey: SheetKey, record: SheetRecord): string | null {
  if (sheetKey === "leads") {
    const isDeleted = Boolean(str(record.deletedAt)) || str(record.status).toUpperCase() === "ARCHIVED";
    const budget = parseMoneyNullable(record.estimatedBudget);
    const nextFu = parseDateSafe(record.nextFollowUp);
    return JSON.stringify([
      str(record.name),
      str(record.company),
      str(record.email).toLowerCase(),
      str(record.phone),
      normalizeEnum(record.source, VALID_LEAD_SOURCES, "OTHER"),
      budget ? Number(budget).toFixed(2) : "",
      str(record.interestedService),
      nextFu ? nextFu.toISOString().slice(0, 10) : "",
      normalizeEnum(record.status, VALID_LEAD_STATUSES, "NEW"),
      str(record.notes),
      isDeleted ? "1" : "0",
    ]);
  }
  if (sheetKey === "clients") {
    const isDeleted = Boolean(str(record.deletedAt)) || str(record.status).toUpperCase() === "ARCHIVED";
    return JSON.stringify([
      str(record.name),
      str(record.companyName),
      str(record.email).toLowerCase(),
      str(record.phone),
      str(record.altPhone),
      str(record.website),
      str(record.country),
      str(record.city),
      str(record.address),
      normalizeEnum(record.type, VALID_CLIENT_TYPES, "COMPANY"),
      normalizeEnum(record.status, VALID_CLIENT_STATUSES, "ACTIVE"),
      str(record.notes),
      isDeleted ? "1" : "0",
    ]);
  }
  if (sheetKey === "users") {
    return JSON.stringify([
      str(record.name),
      str(record.phone),
      str(record.designation),
      str(record.department),
    ]);
  }
  return null;
}

export async function applySheetRecordToSupabase(
  sheetKey: SheetKey,
  record: SheetRecord,
  options: { forceOverwrite?: boolean } = {},
): Promise<SupabaseSyncApplyResult> {
  if (!isSupabaseDbConfigured()) {
    return { action: "skipped", recordId: record.id, reason: "Supabase DB is not configured in this context." };
  }

  switch (sheetKey) {
    case "company":
      return applyCompanyRecord(record, options);
    case "clients":
      return applyClientRecord(record, options);
    case "leads":
      return applyLeadRecord(record, options);
    case "users":
      return applyUserRecord(record, options);
    case "projects":
      return applyProjectRecord(record, options);
    case "finance":
      return applyFinanceRecord(record, options);
    case "outreach":
      return applyOutreachRecord(record, options);
    case "credentials":
      // Credentials spreadsheet stores only vault/secret manager references — kept in sheet + sync mirror.
      return { action: "skipped", recordId: record.id };
  }
}

export async function loadSupabaseRecordsForSheetPush(sheetKey: SheetKey): Promise<
  Array<{ id: string; data: Record<string, unknown> }>
> {
  if (!isSupabaseDbConfigured()) return [];

  if (sheetKey === "company") {
    const company = await db.companySetting.findUnique({ where: { id: "default" } });
    if (!company) return [];
    return [
      {
        id: company.id,
        data: {
          companyName: company.companyName,
          website: str(company.website),
          email: str(company.email),
          phone: str(company.phone),
          address: str(company.address),
          invoicePrefix: company.invoicePrefix,
          currency: company.currency,
          timezone: company.timezone,
          taxRate: company.taxRate.toString(),
          invoiceNotes: str(company.invoiceNotes),
          status: "ACTIVE",
        },
      },
    ];
  }

  if (sheetKey === "clients") {
    const clients = await db.client.findMany({
      where: { deletedAt: null },
      include: { manager: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
    });
    return clients.map((c) => ({
      id: c.id,
      data: {
        name: c.name,
        companyName: str(c.companyName),
        email: str(c.email),
        phone: str(c.phone),
        altPhone: str(c.altPhone),
        website: str(c.website),
        country: str(c.country),
        city: str(c.city),
        address: str(c.address),
        type: c.type,
        status: c.status,
        managerName: str(c.manager?.name),
        notes: str(c.notes),
      },
    }));
  }

  if (sheetKey === "projects") {
    const projects = await db.project.findMany({
      where: { archivedAt: null },
      include: {
        client: { select: { name: true } },
        manager: { select: { name: true } },
      },
      orderBy: { createdAt: "asc" },
    });
    return projects.map((p) => ({
      id: p.id,
      data: {
        code: p.code,
        name: p.name,
        clientId: p.clientId,
        clientName: str(p.client?.name),
        description: str(p.description),
        startDate: p.startDate ? p.startDate.toISOString() : "",
        deadline: p.deadline ? p.deadline.toISOString() : "",
        estimatedBudget: p.estimatedBudget ? p.estimatedBudget.toString() : "",
        finalAmount: p.finalAmount ? p.finalAmount.toString() : "",
        managerName: str(p.manager?.name),
        priority: p.priority,
        status: p.status,
      },
    }));
  }

  if (sheetKey === "finance") {
    const [invoices, payments, expenses] = await Promise.all([
      db.invoice.findMany({ include: { client: { select: { name: true } } }, orderBy: { createdAt: "asc" } }),
      db.payment.findMany({ include: { client: { select: { name: true } } }, orderBy: { createdAt: "asc" } }),
      db.expense.findMany({ where: { archivedAt: null }, orderBy: { createdAt: "asc" } }),
    ]);

    return [
      ...invoices.map((inv) => ({
        id: inv.id,
        data: {
          recordType: "INVOICE",
          reference: inv.number,
          clientId: inv.clientId,
          clientName: str(inv.client?.name),
          projectId: str(inv.projectId),
          title: `Invoice ${inv.number}`,
          category: "INVOICE",
          method: "",
          currency: inv.currency,
          amount: inv.total.toString(),
          amountPaid: inv.amountPaid.toString(),
          balanceDue: inv.balanceDue.toString(),
          issueDate: inv.issueDate.toISOString(),
          dueDate: inv.dueDate.toISOString(),
          paidAt: "",
          status: inv.status,
          notes: str(inv.notes),
        },
      })),
      ...payments.map((pay) => ({
        id: pay.id,
        data: {
          recordType: "PAYMENT",
          reference: pay.reference,
          clientId: pay.clientId,
          clientName: str(pay.client?.name),
          projectId: str(pay.projectId),
          title: `Payment ${pay.reference}`,
          category: "PAYMENT",
          method: pay.method,
          currency: "USD",
          amount: pay.amount.toString(),
          amountPaid: pay.amount.toString(),
          balanceDue: "0",
          issueDate: "",
          dueDate: "",
          paidAt: pay.paidAt.toISOString(),
          status: pay.status,
          notes: str(pay.notes),
        },
      })),
      ...expenses.map((exp) => ({
        id: exp.id,
        data: {
          recordType: "EXPENSE",
          reference: exp.id,
          clientId: "",
          clientName: "",
          projectId: "",
          title: exp.title,
          category: exp.category,
          method: exp.method,
          currency: "USD",
          amount: exp.amount.toString(),
          amountPaid: exp.amount.toString(),
          balanceDue: "0",
          issueDate: exp.date.toISOString(),
          dueDate: "",
          paidAt: exp.date.toISOString(),
          status: "ACTIVE",
          notes: str(exp.description),
        },
      })),
    ];
  }

  if (sheetKey === "leads") {
    const leads = await db.lead.findMany({
      where: { deletedAt: null },
      include: { assignedUser: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
    });
    return leads.map((l) => ({
      id: l.id,
      data: {
        name: l.name,
        company: str(l.company),
        email: str(l.email),
        phone: str(l.phone),
        source: l.source,
        estimatedBudget: l.estimatedBudget ? l.estimatedBudget.toString() : "",
        interestedService: str(l.interestedService),
        assignedTo: str(l.assignedUser?.name),
        nextFollowUp: l.nextFollowUp ? l.nextFollowUp.toISOString().slice(0, 10) : "",
        status: l.status,
        notes: str(l.notes),
        convertedAt: l.convertedAt ? l.convertedAt.toISOString().slice(0, 10) : "",
      },
    }));
  }

  if (sheetKey === "users") {
    const users = await db.user.findMany({
      include: { role: { select: { name: true } } },
      orderBy: { name: "asc" },
    });
    const statusRank = (u: (typeof users)[number]) => {
      if (u.deletedAt) return 2;
      if (u.status === "ACTIVE") return 0;
      return 1;
    };
    const roleRank = (roleName?: string | null) => {
      if (roleName === "SUPER_ADMIN") return 0;
      if (roleName === "ADMIN") return 1;
      return 2;
    };
    users.sort(
      (a, b) =>
        statusRank(a) - statusRank(b) ||
        roleRank(a.role?.name) - roleRank(b.role?.name) ||
        a.name.localeCompare(b.name),
    );

    return users.map((u) => ({
      id: u.id,
      data: {
        name: u.name,
        email: u.email,
        password: str(u.savedPassword),
        phone: str(u.phone),
        role: u.role?.name ? u.role.name.replaceAll("_", " ") : "TEAM MEMBER",
        designation: str(u.designation) || (u.role?.name === "SUPER_ADMIN" ? "Super Admin" : u.role?.name === "ADMIN" ? "Admin" : "Team Member"),
        department: str(u.department) || "General",
        status: u.deletedAt ? "DELETED" : u.status,
        allowedModules:
          u.role?.name === "SUPER_ADMIN"
            ? "ALL MODULES"
            : Array.isArray(u.allowedModules) && u.allowedModules.length > 0
              ? u.allowedModules.map((m) => String(m).replaceAll("_", " ")).join(", ")
              : u.role?.name === "ADMIN"
                ? "All CRM Modules (Admin)"
                : "Assigned Role Modules",
        joiningDate: u.joiningDate ? u.joiningDate.toISOString().slice(0, 10) : u.createdAt.toISOString().slice(0, 10),
        lastLoginAt: u.lastLoginAt
          ? `${u.lastLoginAt.toISOString().slice(0, 16).replace("T", " ")} UTC`
          : "Never",
        deletedAt: u.deletedAt ? u.deletedAt.toISOString() : "",
      },
    }));
  }

  if (sheetKey === "outreach") {
    const enrollments = await db.outreachEnrollment.findMany({
      include: { client: { select: { id: true, name: true, companyName: true, email: true } } },
      orderBy: { createdAt: "asc" },
    });
    return enrollments.map((e) => ({
      id: e.id,
      data: {
        clientId: str(e.clientId),
        clientName: str(e.client?.name),
        clientEmail: str(e.client?.email),
        companyName: str(e.client?.companyName),
        eligible: String(e.eligible),
        optedOut: String(e.optedOut),
        replied: String(e.replied),
        dailyStatus: e.dailyStatus,
        dailySentAt: e.dailySentAt ? e.dailySentAt.toISOString() : "",
        followUpDueAt: e.followUpDueAt ? e.followUpDueAt.toISOString() : "",
        followUpStatus: e.followUpStatus,
        followUpSentAt: e.followUpSentAt ? e.followUpSentAt.toISOString() : "",
        lastError: str(e.lastError),
        notes: str(e.notes),
        status: e.optedOut ? "OPTED_OUT" : e.eligible ? "ACTIVE" : "PAUSED",
      },
    }));
  }

  return [];
}
