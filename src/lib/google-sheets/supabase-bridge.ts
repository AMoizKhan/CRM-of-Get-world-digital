import "server-only";
import { randomUUID } from "crypto";
import { db, nextSequence } from "@/lib/db";
import type {
  ClientStatus,
  ClientType,
  ExpenseCategory,
  InvoiceStatus,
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
    case "projects":
      return applyProjectRecord(record, options);
    case "finance":
      return applyFinanceRecord(record, options);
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

  return [];
}
