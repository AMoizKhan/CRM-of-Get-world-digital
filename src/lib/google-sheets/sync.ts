import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "crypto";
import { revalidatePath } from "next/cache";
import {
  columnIndexToLetter,
  escapeSheetTab,
  formatSheetProfessionally,
  getSpreadsheetMetadata,
  writeSheetValues,
  type RetryOptions,
} from "./client";
import {
  SHEET_DEFINITIONS,
  SHEET_KEYS,
  assertSafeCredentialPayload,
  getSheetTabName,
  getSpreadsheetId,
  isSheetConfigured,
  isSheetKey,
  resolveSheetKeyBySpreadsheetId,
  type SheetKey,
} from "./config";
import {
  ensureSheetInitialized,
  readAllSheetRecords,
  softDeleteSheetRecord,
  updateSheetRecord,
  upsertSheetRecordById,
  writeBackRowMetadata,
} from "./repository";
import {
  deleteLeadInDriveExcel,
  detectDriveExcelFile,
  pullDriveExcelLeadsToSupabase,
  pushAllSupabaseLeadsToDriveExcel,
  testDriveExcelLeadsConnection,
  upsertLeadInDriveExcel,
} from "./drive-xlsx";
import {
  applySheetRecordToSupabase,
  computeIncomingRecordFingerprint,
  isSupabaseDbConfigured,
  loadExistingFieldFingerprints,
  loadSupabaseRecordsForSheetPush,
} from "./supabase-bridge";
import {
  computeRecordFingerprint,
  getMirrorRecord,
  getSyncStore,
  isEchoFromRecentCrmPush,
  markConflictResolved,
  markWebhookEventIfNew,
  recordSyncConflict,
  recordSyncEvent,
  rememberCrmPush,
  updateMirrorRecord,
  type SheetRecord,
} from "./sync-store";

const WEBHOOK_MAX_SKEW_MS = 5 * 60 * 1000;

function safeRevalidate(paths: readonly string[]) {
  for (const path of paths) {
    try {
      revalidatePath(path);
    } catch {
      /* revalidatePath is a no-op outside a Next.js request context (e.g. CLI/unit tests) */
    }
  }
}

function safeEqualText(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function computeWebhookSignature(secret: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

export function verifyWebhookAuth(params: {
  rawBody: string;
  signatureHeader: string | null;
  timestampHeader: string | null;
  authorizationHeader: string | null;
}): { ok: boolean; error?: string } {
  const secret = process.env.GOOGLE_SHEETS_WEBHOOK_SECRET?.trim();
  if (!secret || secret.length < 16) {
    return { ok: false, error: "GOOGLE_SHEETS_WEBHOOK_SECRET is not configured on the server." };
  }

  if (params.signatureHeader && params.timestampHeader) {
    const tsMs = Number(params.timestampHeader);
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > WEBHOOK_MAX_SKEW_MS) {
      return { ok: false, error: "Webhook timestamp is invalid or outside the allowed replay window." };
    }
    const provided = params.signatureHeader.replace(/^sha256=/i, "").trim();
    const expected = computeWebhookSignature(secret, params.timestampHeader, params.rawBody);
    if (!safeEqualText(provided, expected)) {
      return { ok: false, error: "Invalid webhook signature." };
    }
    return { ok: true };
  }

  if (params.authorizationHeader) {
    const match = params.authorizationHeader.match(/^Bearer\s+(.+)$/i);
    if (match && safeEqualText(match[1].trim(), secret)) {
      return { ok: true };
    }
  }

  return { ok: false, error: "Missing or invalid webhook authentication." };
}

export interface SheetPushResult {
  synced: boolean;
  skipped?: boolean;
  sheetKey: SheetKey;
  recordId: string;
  action?: "created" | "updated" | "soft_deleted";
  error?: string;
}

export async function pushRecordToGoogleSheet(
  sheetKey: SheetKey,
  recordId: string,
  data: Record<string, unknown>,
  options: { retry?: RetryOptions } = {},
): Promise<SheetPushResult> {
  if (!isSheetConfigured(sheetKey)) {
    recordSyncEvent({
      sheetKey,
      direction: "crm_to_sheet",
      action: "upsert",
      recordId,
      status: "skipped",
      attempts: 0,
      message: `${SHEET_DEFINITIONS[sheetKey].label} is not configured; skipped push.`,
    });
    return { synced: false, skipped: true, sheetKey, recordId };
  }

  try {
    const result = await upsertSheetRecordById(sheetKey, recordId, data, {
      syncSource: "CRM",
      conflictStrategy: "crm_wins",
      retry: options.retry,
    });
    return {
      synced: true,
      sheetKey,
      recordId: result.record.id,
      action: result.action,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    recordSyncEvent({
      sheetKey,
      direction: "crm_to_sheet",
      action: "upsert",
      recordId,
      status: "error",
      attempts: 1,
      message,
    });
    return { synced: false, sheetKey, recordId, error: message };
  }
}

export async function pushSoftDeleteToGoogleSheet(
  sheetKey: SheetKey,
  recordId: string,
  options: { retry?: RetryOptions } = {},
): Promise<SheetPushResult> {
  if (!isSheetConfigured(sheetKey)) {
    recordSyncEvent({
      sheetKey,
      direction: "crm_to_sheet",
      action: "soft_delete",
      recordId,
      status: "skipped",
      attempts: 0,
      message: `${SHEET_DEFINITIONS[sheetKey].label} is not configured; skipped soft delete.`,
    });
    return { synced: false, skipped: true, sheetKey, recordId };
  }

  try {
    if (sheetKey === "leads" && !options.retry?.fetchImpl) {
      const spreadsheetId = getSpreadsheetId("leads");
      if (spreadsheetId) {
        const probe = await detectDriveExcelFile(spreadsheetId);
        if (probe.isExcel) {
          await deleteLeadInDriveExcel(spreadsheetId, getSheetTabName("leads"), recordId);
          return { synced: true, sheetKey, recordId, action: "soft_deleted" };
        }
      }
    }
    await softDeleteSheetRecord(sheetKey, recordId, {
      syncSource: "CRM",
      retry: options.retry,
    });
    return { synced: true, sheetKey, recordId, action: "soft_deleted" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    recordSyncEvent({
      sheetKey,
      direction: "crm_to_sheet",
      action: "soft_delete",
      recordId,
      status: "error",
      attempts: 1,
      message,
    });
    return { synced: false, sheetKey, recordId, error: message };
  }
}

function isoText(value: Date | string | null | undefined): string {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function textVal(value: unknown): string {
  if (value === undefined || value === null) return "";
  return String(value);
}

export async function syncCompanyToSheet(company: {
  id?: string;
  companyName: string;
  website?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  invoicePrefix?: string | null;
  currency?: string | null;
  timezone?: string | null;
  taxRate?: { toString(): string } | string | number | null;
  invoiceNotes?: string | null;
}) {
  return pushRecordToGoogleSheet("company", company.id || "default", {
    companyName: company.companyName,
    website: textVal(company.website),
    email: textVal(company.email),
    phone: textVal(company.phone),
    address: textVal(company.address),
    invoicePrefix: textVal(company.invoicePrefix),
    currency: textVal(company.currency),
    timezone: textVal(company.timezone),
    taxRate: textVal(company.taxRate),
    invoiceNotes: textVal(company.invoiceNotes),
    status: "ACTIVE",
  });
}

export async function syncClientToSheet(client: {
  id: string;
  name: string;
  companyName?: string | null;
  email?: string | null;
  phone?: string | null;
  altPhone?: string | null;
  website?: string | null;
  country?: string | null;
  city?: string | null;
  address?: string | null;
  type?: string | null;
  status?: string | null;
  managerName?: string | null;
  notes?: string | null;
}) {
  return pushRecordToGoogleSheet("clients", client.id, {
    name: client.name,
    companyName: textVal(client.companyName),
    email: textVal(client.email),
    phone: textVal(client.phone),
    altPhone: textVal(client.altPhone),
    website: textVal(client.website),
    country: textVal(client.country),
    city: textVal(client.city),
    address: textVal(client.address),
    type: textVal(client.type || "COMPANY"),
    status: textVal(client.status || "ACTIVE"),
    managerName: textVal(client.managerName),
    notes: textVal(client.notes),
  });
}

export async function syncProjectToSheet(project: {
  id: string;
  code?: string | null;
  name: string;
  clientId?: string | null;
  clientName?: string | null;
  description?: string | null;
  startDate?: Date | string | null;
  deadline?: Date | string | null;
  estimatedBudget?: { toString(): string } | string | number | null;
  finalAmount?: { toString(): string } | string | number | null;
  managerName?: string | null;
  priority?: string | null;
  status?: string | null;
}) {
  return pushRecordToGoogleSheet("projects", project.id, {
    code: textVal(project.code),
    name: project.name,
    clientId: textVal(project.clientId),
    clientName: textVal(project.clientName),
    description: textVal(project.description),
    startDate: isoText(project.startDate),
    deadline: isoText(project.deadline),
    estimatedBudget: textVal(project.estimatedBudget),
    finalAmount: textVal(project.finalAmount),
    managerName: textVal(project.managerName),
    priority: textVal(project.priority || "MEDIUM"),
    status: textVal(project.status || "PLANNING"),
  });
}

export async function syncInvoiceToSheet(invoice: {
  id: string;
  number?: string | null;
  clientId?: string | null;
  clientName?: string | null;
  projectId?: string | null;
  currency?: string | null;
  total?: { toString(): string } | string | number | null;
  amountPaid?: { toString(): string } | string | number | null;
  balanceDue?: { toString(): string } | string | number | null;
  issueDate?: Date | string | null;
  dueDate?: Date | string | null;
  status?: string | null;
  notes?: string | null;
}) {
  return pushRecordToGoogleSheet("finance", invoice.id, {
    recordType: "INVOICE",
    reference: textVal(invoice.number),
    clientId: textVal(invoice.clientId),
    clientName: textVal(invoice.clientName),
    projectId: textVal(invoice.projectId),
    title: invoice.number ? `Invoice ${invoice.number}` : "Invoice",
    category: "INVOICE",
    method: "",
    currency: textVal(invoice.currency || "USD"),
    amount: textVal(invoice.total),
    amountPaid: textVal(invoice.amountPaid),
    balanceDue: textVal(invoice.balanceDue),
    issueDate: isoText(invoice.issueDate),
    dueDate: isoText(invoice.dueDate),
    paidAt: "",
    status: textVal(invoice.status || "DRAFT"),
    notes: textVal(invoice.notes),
  });
}

export async function syncPaymentToSheet(payment: {
  id: string;
  reference?: string | null;
  clientId?: string | null;
  clientName?: string | null;
  projectId?: string | null;
  method?: string | null;
  currency?: string | null;
  amount?: { toString(): string } | string | number | null;
  paidAt?: Date | string | null;
  status?: string | null;
  notes?: string | null;
}) {
  return pushRecordToGoogleSheet("finance", payment.id, {
    recordType: "PAYMENT",
    reference: textVal(payment.reference),
    clientId: textVal(payment.clientId),
    clientName: textVal(payment.clientName),
    projectId: textVal(payment.projectId),
    title: payment.reference ? `Payment ${payment.reference}` : "Payment",
    category: "PAYMENT",
    method: textVal(payment.method),
    currency: textVal(payment.currency || "USD"),
    amount: textVal(payment.amount),
    amountPaid: textVal(payment.amount),
    balanceDue: "0",
    issueDate: "",
    dueDate: "",
    paidAt: isoText(payment.paidAt),
    status: textVal(payment.status || "COMPLETED"),
    notes: textVal(payment.notes),
  });
}

export async function syncExpenseToSheet(expense: {
  id: string;
  title: string;
  category?: string | null;
  method?: string | null;
  currency?: string | null;
  amount?: { toString(): string } | string | number | null;
  date?: Date | string | null;
  status?: string | null;
  description?: string | null;
}) {
  return pushRecordToGoogleSheet("finance", expense.id, {
    recordType: "EXPENSE",
    reference: expense.id,
    clientId: "",
    clientName: "",
    projectId: "",
    title: expense.title,
    category: textVal(expense.category),
    method: textVal(expense.method),
    currency: textVal(expense.currency || "USD"),
    amount: textVal(expense.amount),
    amountPaid: textVal(expense.amount),
    balanceDue: "0",
    issueDate: isoText(expense.date),
    dueDate: "",
    paidAt: isoText(expense.date),
    status: textVal(expense.status || "ACTIVE"),
    notes: textVal(expense.description),
  });
}

export async function syncLeadToSheet(lead: {
  id: string;
  name: string;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
  source?: string | null;
  estimatedBudget?: { toString(): string } | string | number | null;
  interestedService?: string | null;
  assignedTo?: string | null;
  nextFollowUp?: Date | string | null;
  status?: string | null;
  notes?: string | null;
  convertedAt?: Date | string | null;
}) {
  if (isSheetConfigured("leads")) {
    const spreadsheetId = getSpreadsheetId("leads");
    if (spreadsheetId) {
      const probe = await detectDriveExcelFile(spreadsheetId);
      if (probe.isExcel) {
        try {
          await upsertLeadInDriveExcel(spreadsheetId, getSheetTabName("leads"), lead);
          return { synced: true, sheetKey: "leads" as const, recordId: lead.id, action: "updated" as const };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return { synced: false, sheetKey: "leads" as const, recordId: lead.id, error: message };
        }
      }
    }
  }
  return pushRecordToGoogleSheet("leads", lead.id, {
    name: lead.name,
    company: textVal(lead.company),
    email: textVal(lead.email),
    phone: textVal(lead.phone),
    source: textVal(lead.source || "OTHER"),
    estimatedBudget: textVal(lead.estimatedBudget),
    interestedService: textVal(lead.interestedService),
    assignedTo: textVal(lead.assignedTo),
    nextFollowUp: lead.nextFollowUp ? isoText(lead.nextFollowUp).slice(0, 10) : "",
    status: textVal(lead.status || "NEW"),
    notes: textVal(lead.notes),
    convertedAt: lead.convertedAt ? isoText(lead.convertedAt).slice(0, 10) : "",
  });
}

export async function syncUserToSheet(account: {
  id: string;
  name: string;
  email: string;
  password?: string | null;
  phone?: string | null;
  roleName?: string | null;
  designation?: string | null;
  department?: string | null;
  status?: string | null;
  allowedModules?: unknown;
  joiningDate?: Date | string | null;
  lastLoginAt?: Date | string | null;
}) {
  return pushRecordToGoogleSheet("users", account.id, {
    name: account.name,
    email: account.email,
    ...(account.password !== undefined && account.password !== null ? { password: account.password } : {}),
    phone: textVal(account.phone),
    role: textVal(account.roleName).replaceAll("_", " "),
    designation: textVal(account.designation),
    department: textVal(account.department),
    status: textVal(account.status || "ACTIVE"),
    allowedModules:
      account.roleName === "SUPER_ADMIN"
        ? "ALL MODULES"
        : Array.isArray(account.allowedModules)
          ? account.allowedModules.join(", ")
          : "Role defaults",
    joiningDate: account.joiningDate ? isoText(account.joiningDate).slice(0, 10) : "",
    lastLoginAt: isoText(account.lastLoginAt),
  });
}

export async function syncOutreachToSheet(enrollment: {
  id: string;
  clientId: string;
  clientName?: string | null;
  clientEmail?: string | null;
  companyName?: string | null;
  eligible: boolean;
  optedOut: boolean;
  replied: boolean;
  dailyStatus: string;
  dailySentAt?: Date | string | null;
  followUpDueAt?: Date | string | null;
  followUpStatus: string;
  followUpSentAt?: Date | string | null;
  lastError?: string | null;
  notes?: string | null;
}) {
  return pushRecordToGoogleSheet("outreach", enrollment.id, {
    clientId: enrollment.clientId,
    clientName: textVal(enrollment.clientName),
    clientEmail: textVal(enrollment.clientEmail),
    companyName: textVal(enrollment.companyName),
    eligible: String(enrollment.eligible),
    optedOut: String(enrollment.optedOut),
    replied: String(enrollment.replied),
    dailyStatus: enrollment.dailyStatus,
    dailySentAt: isoText(enrollment.dailySentAt),
    followUpDueAt: isoText(enrollment.followUpDueAt),
    followUpStatus: enrollment.followUpStatus,
    followUpSentAt: isoText(enrollment.followUpSentAt),
    lastError: textVal(enrollment.lastError),
    notes: textVal(enrollment.notes),
    status: enrollment.optedOut ? "OPTED_OUT" : enrollment.eligible ? "ACTIVE" : "PAUSED",
  });
}

export interface InboundWebhookPayload {
  eventId?: string;
  spreadsheetId?: string;
  sheetKey?: string;
  tabName?: string;
  eventType?: "edit" | "create" | "delete" | "batch_sync";
  rowNumber?: number;
  record?: Record<string, unknown>;
  records?: { rowNumber?: number; data: Record<string, unknown> }[];
  editedBy?: string;
  editedAt?: string;
}

export interface InboundWebhookResult {
  ok: boolean;
  sheetKey: SheetKey;
  processed: number;
  skipped: number;
  conflicts: number;
  assignedIds: { rowNumber: number; id: string }[];
  errors: string[];
}

function normalizeInboundRecord(
  sheetKey: SheetKey,
  raw: Record<string, unknown>,
  rowNumber?: number,
): { record: SheetRecord; generatedId: boolean } {
  const def = SHEET_DEFINITIONS[sheetKey];
  const out: Record<string, string | number | undefined> = { rowNumber };

  for (const col of def.columns) {
    const val = raw[col];
    out[col] = val === undefined || val === null ? "" : String(val).trim();
  }

  let generatedId = false;
  if (!out.id) {
    out.id = `${def.idPrefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    generatedId = true;
  }

  const parsedVersion = Number.parseInt(String(out.version || "1"), 10);
  const now = new Date().toISOString();
  out.version = Number.isFinite(parsedVersion) && parsedVersion > 0 ? parsedVersion : 1;
  out.createdAt = String(out.createdAt || now);
  out.updatedAt = String(out.updatedAt || now);
  out.deletedAt = String(out.deletedAt || "");
  out.syncSource = String(out.syncSource || "GOOGLE_SHEETS");
  out.lastSyncedAt = now;

  return { record: out as SheetRecord, generatedId };
}

export async function processSheetWebhookEvent(
  payload: InboundWebhookPayload,
  options: { retry?: RetryOptions; persistToDb?: boolean } = {},
): Promise<InboundWebhookResult> {
  let sheetKey: SheetKey | null = null;
  if (payload.spreadsheetId) {
    sheetKey = resolveSheetKeyBySpreadsheetId(payload.spreadsheetId, payload.tabName);
  }
  if (!sheetKey && payload.sheetKey && isSheetKey(payload.sheetKey)) {
    const configuredId = getSpreadsheetId(payload.sheetKey);
    if (!payload.spreadsheetId || !configuredId || configuredId === payload.spreadsheetId) {
      sheetKey = payload.sheetKey;
    }
  }
  if (!sheetKey) {
    throw new Error("Webhook spreadsheetId/sheetKey does not match any of the 5 configured CRM spreadsheets.");
  }

  if (payload.eventId && !markWebhookEventIfNew(payload.eventId)) {
    recordSyncEvent({
      sheetKey,
      direction: "sheet_to_crm",
      action: "webhook_dedupe",
      status: "skipped",
      attempts: 1,
      message: `Skipped duplicate webhook event ${payload.eventId}.`,
    });
    return { ok: true, sheetKey, processed: 0, skipped: 1, conflicts: 0, assignedIds: [], errors: [] };
  }

  const items: { rowNumber?: number; data: Record<string, unknown> }[] =
    payload.records && Array.isArray(payload.records)
      ? payload.records
      : payload.record
        ? [{ rowNumber: payload.rowNumber, data: payload.record }]
        : [];

  let processed = 0;
  let skipped = 0;
  let conflicts = 0;
  const assignedIds: { rowNumber: number; id: string }[] = [];
  const errors: string[] = [];

  for (const item of items) {
    try {
      if (sheetKey === "credentials") {
        assertSafeCredentialPayload(item.data);
      }

      const { record, generatedId } = normalizeInboundRecord(sheetKey, item.data, item.rowNumber);

      if (payload.eventType === "delete" && !record.deletedAt) {
        record.deletedAt = new Date().toISOString();
        record.status = "ARCHIVED";
      }

      // Loop prevention: ignore echo immediately caused by our own CRM -> Sheet write.
      if (!generatedId && isEchoFromRecentCrmPush(sheetKey, record.id, record)) {
        skipped += 1;
        recordSyncEvent({
          sheetKey,
          direction: "sheet_to_crm",
          action: "loop_skip",
          recordId: record.id,
          status: "skipped",
          attempts: 1,
          message: `Skipped echo webhook for ${record.id} (matches recent CRM push).`,
        });
        continue;
      }

      const existing = getMirrorRecord(sheetKey, record.id);
      if (existing) {
        const sameContent =
          computeRecordFingerprint(sheetKey, existing) === computeRecordFingerprint(sheetKey, record);
        if (sameContent) {
          skipped += 1;
          continue;
        }

        // Conflict detection: CRM cache has a newer version than the incoming sheet edit.
        const incomingVersion = record.version;
        if (
          existing.syncSource === "CRM" &&
          existing.version > incomingVersion &&
          existing.updatedAt > record.updatedAt
        ) {
          conflicts += 1;
          const crmMap: Record<string, string> = {};
          const sheetMap: Record<string, string> = {};
          for (const col of SHEET_DEFINITIONS[sheetKey].columns) {
            crmMap[col] = String(existing[col] ?? "");
            sheetMap[col] = String(record[col] ?? "");
          }
          recordSyncConflict({
            sheetKey,
            recordId: record.id,
            direction: "sheet_to_crm",
            crmVersion: existing.version,
            sheetVersion: incomingVersion,
            crmUpdatedAt: existing.updatedAt,
            sheetUpdatedAt: record.updatedAt,
            crmData: crmMap,
            sheetData: sheetMap,
          });
          recordSyncEvent({
            sheetKey,
            direction: "sheet_to_crm",
            action: "conflict",
            recordId: record.id,
            status: "conflict",
            attempts: 1,
            message: `Conflict detected for ${record.id}: CRM v${existing.version} vs Sheet v${incomingVersion}.`,
          });
          continue;
        }
      }

      const nextVersion = existing ? Math.max(existing.version, record.version) + 1 : record.version;
      const now = new Date().toISOString();
      const candidateRecord: SheetRecord = {
        ...record,
        version: nextVersion,
        updatedAt: payload.editedAt || record.updatedAt || now,
        syncSource: "GOOGLE_SHEETS",
        lastSyncedAt: now,
      };

      const shouldPersist = options.persistToDb ?? isSupabaseDbConfigured();
      let canonicalId = candidateRecord.id;
      let idChangedByDedupe = false;

      if (shouldPersist) {
        const dbOutcome = await applySheetRecordToSupabase(sheetKey, candidateRecord);
        if (dbOutcome.action === "conflict") {
          conflicts += 1;
          const sheetMap: Record<string, string> = {};
          for (const col of SHEET_DEFINITIONS[sheetKey].columns) {
            sheetMap[col] = String(candidateRecord[col] ?? "");
          }
          recordSyncConflict({
            sheetKey,
            recordId: dbOutcome.recordId,
            direction: "sheet_to_crm",
            crmVersion: existing?.version ?? candidateRecord.version,
            sheetVersion: record.version,
            crmUpdatedAt: dbOutcome.crmUpdatedAt || now,
            sheetUpdatedAt: candidateRecord.updatedAt,
            crmData: dbOutcome.crmData || {},
            sheetData: sheetMap,
          });
          recordSyncEvent({
            sheetKey,
            direction: "sheet_to_crm",
            action: "conflict",
            recordId: dbOutcome.recordId,
            status: "conflict",
            attempts: 1,
            message: `Skipped overwriting newer Supabase record ${dbOutcome.recordId} (${dbOutcome.crmUpdatedAt}) with older sheet edit (${candidateRecord.updatedAt}).`,
          });
          continue;
        }
        if (dbOutcome.recordId && dbOutcome.recordId !== canonicalId) {
          canonicalId = dbOutcome.recordId;
          idChangedByDedupe = true;
        }
      }

      const syncedRecord: SheetRecord = {
        ...candidateRecord,
        id: canonicalId,
      };

      updateMirrorRecord(sheetKey, syncedRecord);

      // Write back generated or deduplicated canonical ID / metadata to the sheet row.
      if ((generatedId || idChangedByDedupe) && item.rowNumber && isSheetConfigured(sheetKey)) {
        rememberCrmPush(sheetKey, syncedRecord.id, syncedRecord);
        await writeBackRowMetadata(sheetKey, item.rowNumber, syncedRecord, options.retry);
        assignedIds.push({ rowNumber: item.rowNumber, id: syncedRecord.id });
      }

      processed += 1;
      recordSyncEvent({
        sheetKey,
        direction: "sheet_to_crm",
        action: generatedId ? "sheet_create" : payload.eventType || "sheet_edit",
        recordId: syncedRecord.id,
        status: "ok",
        attempts: 1,
        message: `Synchronized ${syncedRecord.id} (v${syncedRecord.version}) from ${SHEET_DEFINITIONS[sheetKey].label}.`,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      errors.push(msg);
      recordSyncEvent({
        sheetKey,
        direction: "sheet_to_crm",
        action: "webhook_error",
        status: "error",
        attempts: 1,
        message: msg,
      });
    }
  }

  if (processed > 0) {
    safeRevalidate(SHEET_DEFINITIONS[sheetKey].revalidatePaths);
  }

  return {
    ok: errors.length === 0,
    sheetKey,
    processed,
    skipped,
    conflicts,
    assignedIds,
    errors,
  };
}

export async function pullSheetFromGoogle(
  sheetKey: SheetKey,
  options: { retry?: RetryOptions; persistToDb?: boolean; forceSheetWins?: boolean } = {},
): Promise<{
  sheetKey: SheetKey;
  recordCount: number;
  created: number;
  updated: number;
  softDeleted: number;
  conflicts: number;
  skipped: number;
  attempts: number;
}> {
  const shouldPersist = options.persistToDb ?? isSupabaseDbConfigured();

  if (sheetKey === "leads" && shouldPersist && !options.retry?.fetchImpl) {
    const spreadsheetId = getSpreadsheetId("leads");
    if (spreadsheetId) {
      const probe = await detectDriveExcelFile(spreadsheetId);
      if (probe.isExcel) {
        const res = await pullDriveExcelLeadsToSupabase(spreadsheetId, getSheetTabName("leads"));
        safeRevalidate(SHEET_DEFINITIONS.leads.revalidatePaths);
        return res;
      }
    }
  }

  const init = await ensureSheetInitialized(sheetKey, options.retry);
  const { records, attempts } = await readAllSheetRecords(sheetKey, {
    includeDeleted: true,
    includeMissingId: true,
    retry: options.retry,
  });

  let created = 0;
  let updated = 0;
  let softDeleted = 0;
  let conflicts = 0;
  let skipped = 0;

  if (shouldPersist) {
    const existingFingerprints = await loadExistingFieldFingerprints(sheetKey);
    const nowIso = new Date().toISOString();

    for (const record of records) {
      const wasMissingId = !record.id;
      if (wasMissingId) {
        record.id = `${SHEET_DEFINITIONS[sheetKey].idPrefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
        record.version = 1;
        record.createdAt = record.createdAt || nowIso;
        record.updatedAt = record.updatedAt || nowIso;
        record.syncSource = "GOOGLE_SHEETS";
        record.lastSyncedAt = nowIso;
      }

      // Fast-path: skip unchanged rows in memory (0 DB queries!)
      if (!wasMissingId && existingFingerprints && existingFingerprints.has(record.id)) {
        const incomingFp = computeIncomingRecordFingerprint(sheetKey, record);
        if (incomingFp && existingFingerprints.get(record.id) === incomingFp) {
          skipped += 1;
          continue;
        }
      }

      const outcome = await applySheetRecordToSupabase(sheetKey, record, {
        // When explicitly refreshing from Sheet (or when a human manually added/edited without updatedAt),
        // apply their Google Sheet change directly into Supabase CRM.
        forceOverwrite: Boolean(options.forceSheetWins) || wasMissingId || !record.updatedAt,
      });

      if (outcome.action === "created") {
        created += 1;
        if (wasMissingId && record.rowNumber) {
          record.id = outcome.recordId || record.id;
          await writeBackRowMetadata(sheetKey, record.rowNumber, record, options.retry).catch(() => undefined);
          updateMirrorRecord(sheetKey, record);
        }
      } else if (outcome.action === "updated") {
        updated += 1;
      } else if (outcome.action === "soft_deleted") {
        softDeleted += 1;
      } else if (outcome.action === "skipped") {
        skipped += 1;
      } else if (outcome.action === "conflict") {
        conflicts += 1;
        const sheetMap: Record<string, string> = {};
        for (const col of SHEET_DEFINITIONS[sheetKey].columns) {
          sheetMap[col] = String(record[col] ?? "");
        }
        recordSyncConflict({
          sheetKey,
          recordId: outcome.recordId,
          direction: "pull",
          crmVersion: record.version,
          sheetVersion: record.version,
          crmUpdatedAt: outcome.crmUpdatedAt || new Date().toISOString(),
          sheetUpdatedAt: record.updatedAt,
          crmData: outcome.crmData || {},
          sheetData: sheetMap,
        });
      }
    }
  }

  const activeCount = records.filter((r) => !r.deletedAt).length;
  recordSyncEvent({
    sheetKey,
    direction: "pull",
    action: "pull_all",
    status: conflicts > 0 ? "conflict" : "ok",
    attempts: init.attempts + attempts,
    message: `Pulled ${activeCount} active record(s) from ${SHEET_DEFINITIONS[sheetKey].label} (created: ${created}, updated: ${updated}, soft-deleted: ${softDeleted}, conflicts: ${conflicts}).`,
  });

  safeRevalidate(SHEET_DEFINITIONS[sheetKey].revalidatePaths);
  return {
    sheetKey,
    recordCount: activeCount,
    created,
    updated,
    softDeleted,
    conflicts,
    skipped,
    attempts: init.attempts + attempts,
  };
}

export async function pushAllSupabaseToGoogleSheet(
  sheetKey: SheetKey,
  options: { retry?: RetryOptions; passwordOverrides?: Record<string, string> } = {},
): Promise<{ sheetKey: SheetKey; pushed: number; failed: number; errors: string[] }> {
  if (!isSheetConfigured(sheetKey)) {
    throw new Error(`${SHEET_DEFINITIONS[sheetKey].label} is not configured.`);
  }
  if (sheetKey === "leads" && !options.retry?.fetchImpl) {
    const spreadsheetId = getSpreadsheetId("leads");
    if (spreadsheetId) {
      const probe = await detectDriveExcelFile(spreadsheetId);
      if (probe.isExcel) {
        return pushAllSupabaseLeadsToDriveExcel(spreadsheetId, getSheetTabName("leads"));
      }
    }
  }
  const init = await ensureSheetInitialized(sheetKey, options.retry);
  const existing = await readAllSheetRecords(sheetKey, { includeDeleted: true, retry: options.retry });
  const rows = await loadSupabaseRecordsForSheetPush(sheetKey);

  const def = SHEET_DEFINITIONS[sheetKey];
  const now = new Date().toISOString();
  const byId = new Map<string, SheetRecord>();
  for (const rec of existing.records) {
    if (rec.id) byId.set(rec.id, rec);
  }

  const orderedRecords: SheetRecord[] = [];
  const pushedIds = new Set<string>();

  for (const row of rows) {
    const prev = byId.get(row.id);
    const merged: Record<string, string | number | undefined> = {};
    for (const col of def.columns) {
      if (col in row.data && row.data[col] !== undefined && row.data[col] !== null) {
        merged[col] = String(row.data[col]);
      } else if (prev && prev[col] !== undefined) {
        merged[col] = prev[col];
      } else {
        merged[col] = "";
      }
    }
    merged.id = row.id;
    if (sheetKey === "users") {
      const override = options.passwordOverrides?.[row.id];
      if (override !== undefined) {
        merged.password = override;
      } else if (String(merged.password || "").trim() === "" && prev?.password !== undefined && String(prev.password).trim() !== "") {
        merged.password = String(prev.password);
      }
    }
    merged.version = prev ? prev.version + 1 : 1;
    merged.createdAt = prev?.createdAt || now;
    merged.updatedAt = now;
    merged.deletedAt =
      "deletedAt" in row.data && row.data.deletedAt !== undefined && row.data.deletedAt !== null
        ? String(row.data.deletedAt)
        : "";
    merged.syncSource = "CRM";
    merged.lastSyncedAt = now;
    const finalRecord = merged as SheetRecord;
    byId.set(row.id, finalRecord);
    pushedIds.add(row.id);
    orderedRecords.push(finalRecord);
    updateMirrorRecord(sheetKey, finalRecord);
    rememberCrmPush(sheetKey, row.id, finalRecord);
  }

  for (const [id, rec] of byId.entries()) {
    if (!pushedIds.has(id)) orderedRecords.push(rec);
  }

  const allRecords = orderedRecords;
  const matrix: string[][] = [
    [...def.columns],
    ...allRecords.map((rec) =>
      def.columns.map((col) => {
        const val = rec[col];
        return val === undefined || val === null ? "" : String(val);
      }),
    ),
  ];

  const lastCol = columnIndexToLetter(def.columns.length - 1);
  const targetRange = `${escapeSheetTab(init.tabName)}!A1:${lastCol}${matrix.length}`;
  await writeSheetValues(init.spreadsheetId, targetRange, matrix, options.retry);

  await formatSheetProfessionally(
    init.spreadsheetId,
    init.tabName,
    def.columns.length,
    sheetKey === "users"
      ? {
          ...options.retry,
          makeFirstTab: true,
          rowCount: allRecords.length,
          hideIdColumn: true,
          hideTrailingColumnsFrom: 12,
          roleColumnIndex: 5,
          statusColumnIndex: 8,
        }
      : {
          ...options.retry,
          rowCount: allRecords.length,
        },
  );

  recordSyncEvent({
    sheetKey,
    direction: "crm_to_sheet",
    action: "push_all",
    status: "ok",
    attempts: 1,
    message: `Batch-pushed ${rows.length} Supabase record(s) to ${def.label} (${allRecords.length} total row(s)).`,
  });

  return { sheetKey, pushed: rows.length, failed: 0, errors: [] };
}

export async function resolveSyncConflict(
  conflictId: string,
  resolution: "crm_wins" | "sheet_wins" | "dismissed",
  options: { retry?: RetryOptions; persistToDb?: boolean } = {},
) {
  const store = getSyncStore();
  const conflict = store.conflicts.find((c) => c.id === conflictId);
  if (!conflict) {
    throw new Error(`Conflict "${conflictId}" was not found.`);
  }

  if (resolution === "crm_wins") {
    await updateSheetRecord(conflict.sheetKey, conflict.recordId, conflict.crmData, {
      conflictStrategy: "crm_wins",
      syncSource: "CRM",
      retry: options.retry,
    });
  } else if (resolution === "sheet_wins") {
    const now = new Date().toISOString();
    const record: SheetRecord = {
      ...conflict.sheetData,
      id: conflict.recordId,
      version: Math.max(conflict.crmVersion, conflict.sheetVersion),
      createdAt: conflict.sheetData.createdAt || now,
      updatedAt: conflict.sheetUpdatedAt || now,
      deletedAt: conflict.sheetData.deletedAt || "",
      syncSource: "GOOGLE_SHEETS",
      lastSyncedAt: now,
    };
    const shouldPersist = options.persistToDb ?? isSupabaseDbConfigured();
    if (shouldPersist) {
      await applySheetRecordToSupabase(conflict.sheetKey, record, { forceOverwrite: true });
    }
    updateMirrorRecord(conflict.sheetKey, record);
    safeRevalidate(SHEET_DEFINITIONS[conflict.sheetKey].revalidatePaths);
  }

  const resolved = markConflictResolved(conflictId, resolution);
  recordSyncEvent({
    sheetKey: conflict.sheetKey,
    direction: resolution === "crm_wins" ? "crm_to_sheet" : "sheet_to_crm",
    action: "resolve_conflict",
    recordId: conflict.recordId,
    status: "ok",
    attempts: 1,
    message: `Resolved conflict ${conflictId} using "${resolution}".`,
  });
  return resolved;
}

export interface SheetConnectionTestResult {
  sheetKey: SheetKey;
  label: string;
  configured: boolean;
  connected: boolean;
  spreadsheetTitle?: string;
  tabName: string;
  headersReady?: boolean;
  activeRecords?: number;
  attempts: number;
  error?: string;
}

export async function testSheetConnection(
  sheetKey: SheetKey,
  options: { retry?: RetryOptions } = {},
): Promise<SheetConnectionTestResult> {
  const def = SHEET_DEFINITIONS[sheetKey];
  const tabName = getSheetTabName(sheetKey);

  if (!isSheetConfigured(sheetKey)) {
    return {
      sheetKey,
      label: def.label,
      configured: false,
      connected: false,
      tabName,
      attempts: 0,
      error: `Missing service account credentials or ${def.envIdVar}.`,
    };
  }

  const spreadsheetId = getSpreadsheetId(sheetKey)!;
  try {
    if (sheetKey === "leads" && !options.retry?.fetchImpl) {
      const probe = await detectDriveExcelFile(spreadsheetId);
      if (probe.isExcel) {
        return await testDriveExcelLeadsConnection(spreadsheetId, tabName);
      }
    }
    const meta = await getSpreadsheetMetadata(spreadsheetId, options.retry);
    const init = await ensureSheetInitialized(sheetKey, options.retry);
    const read = await readAllSheetRecords(sheetKey, { includeDeleted: false, retry: options.retry });
    const attempts = meta.attempts + init.attempts + read.attempts;

    recordSyncEvent({
      sheetKey,
      direction: "test",
      action: "connection_test",
      status: "ok",
      attempts,
      message: `Connected to "${meta.data.properties.title}" (${tabName}) — ${read.records.length} active record(s).`,
    });

    return {
      sheetKey,
      label: def.label,
      configured: true,
      connected: true,
      spreadsheetTitle: meta.data.properties.title,
      tabName,
      headersReady: true,
      activeRecords: read.records.length,
      attempts,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    recordSyncEvent({
      sheetKey,
      direction: "test",
      action: "connection_test",
      status: "error",
      attempts: 1,
      message,
    });
    return {
      sheetKey,
      label: def.label,
      configured: true,
      connected: false,
      tabName,
      attempts: 1,
      error: message,
    };
  }
}

export async function testAllSheetConnections(options: { retry?: RetryOptions } = {}) {
  const results = await Promise.all(SHEET_KEYS.map((key) => testSheetConnection(key, options)));
  const configuredResults = results.filter((r) => r.configured);
  const allConnected = configuredResults.length > 0 && configuredResults.every((r) => r.connected);
  return {
    ok: allConnected,
    testedAt: new Date().toISOString(),
    results,
  };
}
