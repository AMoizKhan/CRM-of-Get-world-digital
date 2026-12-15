import "server-only";
import { randomUUID } from "crypto";
import {
  GoogleSheetsConfigError,
  appendSheetRow,
  columnIndexToLetter,
  ensureSheetTabExists,
  escapeSheetTab,
  formatSheetProfessionally,
  readSheetValues,
  writeSheetValues,
  type RetryOptions,
} from "./client";
import {
  SHEET_DEFINITIONS,
  assertSafeCredentialPayload,
  getSheetTabName,
  getSpreadsheetId,
  validateSheetInput,
  type SheetKey,
} from "./config";
import {
  recordSyncConflict,
  recordSyncEvent,
  rememberCrmPush,
  replaceMirrorRecords,
  updateMirrorRecord,
  type SheetRecord,
} from "./sync-store";

export class GoogleSheetsConflictError extends Error {
  readonly status = 409;
  readonly recordId: string;
  readonly expectedVersion?: number;
  readonly actualVersion: number;
  readonly actualUpdatedAt: string;
  readonly serverRecord: SheetRecord;
  readonly conflictId: string;

  constructor(params: {
    sheetKey: SheetKey;
    recordId: string;
    expectedVersion?: number;
    actualVersion: number;
    actualUpdatedAt: string;
    serverRecord: SheetRecord;
    conflictId: string;
  }) {
    super(
      `Conflict on ${params.sheetKey}/${params.recordId}: expected version ${params.expectedVersion ?? "unknown"}, but Google Sheet is at version ${params.actualVersion} (${params.actualUpdatedAt}).`,
    );
    this.name = "GoogleSheetsConflictError";
    this.recordId = params.recordId;
    this.expectedVersion = params.expectedVersion;
    this.actualVersion = params.actualVersion;
    this.actualUpdatedAt = params.actualUpdatedAt;
    this.serverRecord = params.serverRecord;
    this.conflictId = params.conflictId;
  }
}

export class GoogleSheetsDuplicateError extends Error {
  readonly status = 409;
  readonly recordId: string;
  constructor(sheetKey: SheetKey, recordId: string) {
    super(`Record "${recordId}" already exists in ${SHEET_DEFINITIONS[sheetKey].label}.`);
    this.name = "GoogleSheetsDuplicateError";
    this.recordId = recordId;
  }
}

export class GoogleSheetsNotFoundError extends Error {
  readonly status = 404;
  readonly recordId: string;
  constructor(sheetKey: SheetKey, recordId: string) {
    super(`Record "${recordId}" was not found in ${SHEET_DEFINITIONS[sheetKey].label}.`);
    this.name = "GoogleSheetsNotFoundError";
    this.recordId = recordId;
  }
}

export type ConflictStrategy = "reject" | "crm_wins" | "sheet_wins";

export interface ListRecordsQuery {
  q?: string;
  status?: string;
  recordType?: string;
  clientId?: string;
  projectId?: string;
  environment?: string;
  includeDeleted?: boolean;
  page?: number;
  pageSize?: number;
}

export interface UpdateRecordOptions {
  expectedVersion?: number;
  expectedUpdatedAt?: string;
  conflictStrategy?: ConflictStrategy;
  syncSource?: string;
  retry?: RetryOptions;
}

function requireSpreadsheetId(key: SheetKey): string {
  const id = getSpreadsheetId(key);
  if (!id) {
    const def = SHEET_DEFINITIONS[key];
    throw new GoogleSheetsConfigError(
      `${def.label} spreadsheet is not configured. Set ${def.envIdVar} in environment variables.`,
    );
  }
  return id;
}

function generateRecordId(key: SheetKey): string {
  return `${SHEET_DEFINITIONS[key].idPrefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function fullRange(key: SheetKey): string {
  const tab = escapeSheetTab(getSheetTabName(key));
  const lastCol = columnIndexToLetter(SHEET_DEFINITIONS[key].columns.length - 1);
  return `${tab}!A:${lastCol}`;
}

function rowRange(key: SheetKey, rowNumber: number): string {
  const tab = escapeSheetTab(getSheetTabName(key));
  const lastCol = columnIndexToLetter(SHEET_DEFINITIONS[key].columns.length - 1);
  return `${tab}!A${rowNumber}:${lastCol}${rowNumber}`;
}

function serializeRecord(key: SheetKey, record: SheetRecord): string[] {
  return SHEET_DEFINITIONS[key].columns.map((col) => {
    const val = record[col];
    return val === undefined || val === null ? "" : String(val);
  });
}

function parseRow(key: SheetKey, headers: string[], row: string[], rowNumber: number): SheetRecord | null {
  const canonical = SHEET_DEFINITIONS[key].columns;
  const headerIndex = new Map<string, number>();
  headers.forEach((h, idx) => {
    const clean = h.trim();
    if (clean) headerIndex.set(clean, idx);
  });

  const record: Record<string, string | number | undefined> = { rowNumber };
  let hasAnyValue = false;

  for (let i = 0; i < canonical.length; i += 1) {
    const col = canonical[i];
    const colIdx = headerIndex.has(col) ? headerIndex.get(col)! : i;
    const raw = (row[colIdx] ?? "").trim();
    if (raw) hasAnyValue = true;
    record[col] = raw;
  }

  if (!hasAnyValue) return null;

  const parsedVersion = Number.parseInt(String(record.version || "1"), 10);
  record.version = Number.isFinite(parsedVersion) && parsedVersion > 0 ? parsedVersion : 1;
  record.id = String(record.id || "");
  record.createdAt = String(record.createdAt || "");
  record.updatedAt = String(record.updatedAt || "");
  record.deletedAt = String(record.deletedAt || "");
  record.syncSource = String(record.syncSource || "");
  record.lastSyncedAt = String(record.lastSyncedAt || "");

  return record as SheetRecord;
}

function toStringMap(record: SheetRecord): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(record)) {
    if (k === "rowNumber" || v === undefined) continue;
    out[k] = String(v);
  }
  return out;
}

export async function ensureSheetInitialized(
  key: SheetKey,
  retry?: RetryOptions,
): Promise<{ spreadsheetId: string; tabName: string; headersInitialized: boolean; attempts: number }> {
  const spreadsheetId = requireSpreadsheetId(key);
  const tabName = getSheetTabName(key);
  const ensured = await ensureSheetTabExists(spreadsheetId, tabName, retry);
  let attempts = ensured.attempts;

  const headerRange = `${escapeSheetTab(tabName)}!A1:${columnIndexToLetter(SHEET_DEFINITIONS[key].columns.length - 1)}1`;
  const existing = await readSheetValues(spreadsheetId, headerRange, retry);
  attempts += existing.attempts;

  const firstRow = existing.values[0] ?? [];
  const expectedCols = [...SHEET_DEFINITIONS[key].columns];
  const needsHeader =
    firstRow.length === 0 || firstRow[0]?.trim() !== "id" || firstRow.length < expectedCols.length;

  if (needsHeader) {
    const write = await writeSheetValues(spreadsheetId, headerRange, [expectedCols], retry);
    attempts += write.attempts;
    await formatSheetProfessionally(spreadsheetId, tabName, expectedCols.length, retry);
  }

  return { spreadsheetId, tabName, headersInitialized: needsHeader, attempts };
}

export async function readAllSheetRecords(
  key: SheetKey,
  options: { includeDeleted?: boolean; includeMissingId?: boolean; retry?: RetryOptions } = {},
): Promise<{ records: SheetRecord[]; attempts: number }> {
  const spreadsheetId = requireSpreadsheetId(key);
  const { values, attempts } = await readSheetValues(spreadsheetId, fullRange(key), options.retry);

  if (values.length <= 1) {
    replaceMirrorRecords(key, []);
    return { records: [], attempts };
  }

  const headers = values[0];
  const all: SheetRecord[] = [];
  const seenIds = new Set<string>();

  for (let i = 1; i < values.length; i += 1) {
    const parsed = parseRow(key, headers, values[i], i + 1);
    if (!parsed) continue;
    if (!parsed.id) {
      if (!options.includeMissingId) continue;
      all.push(parsed);
      continue;
    }
    if (seenIds.has(parsed.id)) continue;
    seenIds.add(parsed.id);
    all.push(parsed);
  }

  replaceMirrorRecords(key, all);
  const filtered = options.includeDeleted ? all : all.filter((r) => !r.deletedAt);
  return { records: filtered, attempts };
}

export async function listSheetRecords(
  key: SheetKey,
  query: ListRecordsQuery = {},
  retry?: RetryOptions,
): Promise<{ items: SheetRecord[]; total: number; page: number; pageSize: number; attempts: number }> {
  const { records, attempts } = await readAllSheetRecords(key, {
    includeDeleted: Boolean(query.includeDeleted),
    retry,
  });

  const q = query.q?.trim().toLowerCase() || "";
  const status = query.status?.trim().toUpperCase() || "";
  const recordType = query.recordType?.trim().toUpperCase() || "";
  const clientId = query.clientId?.trim() || "";
  const projectId = query.projectId?.trim() || "";
  const environment = query.environment?.trim().toLowerCase() || "";

  const searchable = SHEET_DEFINITIONS[key].searchableFields;

  const filtered = records.filter((rec) => {
    if (status && String(rec.status || "").toUpperCase() !== status) return false;
    if (recordType && String(rec.recordType || "").toUpperCase() !== recordType) return false;
    if (clientId && String(rec.clientId || "") !== clientId) return false;
    if (projectId && String(rec.projectId || "") !== projectId) return false;
    if (environment && String(rec.environment || "").toLowerCase() !== environment) return false;
    if (q) {
      const matched = searchable.some((field) => String(rec[field] || "").toLowerCase().includes(q));
      if (!matched) return false;
    }
    return true;
  });

  filtered.sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));

  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, query.pageSize ?? 25));
  const start = (page - 1) * pageSize;

  return {
    items: filtered.slice(start, start + pageSize),
    total: filtered.length,
    page,
    pageSize,
    attempts,
  };
}

export async function getSheetRecordById(
  key: SheetKey,
  id: string,
  options: { includeDeleted?: boolean; retry?: RetryOptions } = {},
): Promise<{ record: SheetRecord | null; attempts: number }> {
  const { records, attempts } = await readAllSheetRecords(key, {
    includeDeleted: true,
    retry: options.retry,
  });
  const found = records.find((r) => r.id === id) ?? null;
  if (!found || (!options.includeDeleted && found.deletedAt)) {
    return { record: null, attempts };
  }
  return { record: found, attempts };
}

export async function createSheetRecord(
  key: SheetKey,
  input: Record<string, unknown>,
  options: { syncSource?: string; retry?: RetryOptions } = {},
): Promise<{ record: SheetRecord; attempts: number }> {
  const cleaned = validateSheetInput(key, input, false);
  const init = await ensureSheetInitialized(key, options.retry);
  let attempts = init.attempts;

  const existing = await readAllSheetRecords(key, { includeDeleted: true, retry: options.retry });
  attempts += existing.attempts;

  const id = cleaned.id?.trim() || generateRecordId(key);
  if (existing.records.some((r) => r.id === id)) {
    throw new GoogleSheetsDuplicateError(key, id);
  }

  const now = new Date().toISOString();
  const syncSource = options.syncSource || "CRM";

  const record: SheetRecord = {
    ...cleaned,
    id,
    status: cleaned.status || "ACTIVE",
    version: 1,
    createdAt: now,
    updatedAt: now,
    deletedAt: "",
    syncSource,
    lastSyncedAt: now,
  };

  if (key === "credentials") {
    assertSafeCredentialPayload(record);
  }

  const appended = await appendSheetRow(init.spreadsheetId, fullRange(key), serializeRecord(key, record), options.retry);
  attempts += appended.attempts;

  const rowMatch = appended.updatedRange?.match(/![A-Z]+(\d+):/);
  if (rowMatch) {
    record.rowNumber = Number.parseInt(rowMatch[1], 10);
  }

  rememberCrmPush(key, record.id, record);
  updateMirrorRecord(key, record);
  recordSyncEvent({
    sheetKey: key,
    direction: "crm_to_sheet",
    action: "create",
    recordId: record.id,
    status: "ok",
    attempts,
    message: `Created ${record.id} in ${SHEET_DEFINITIONS[key].label}.`,
  });

  return { record, attempts };
}

export async function updateSheetRecord(
  key: SheetKey,
  id: string,
  patch: Record<string, unknown>,
  options: UpdateRecordOptions = {},
): Promise<{ record: SheetRecord; attempts: number; conflictResolved?: string }> {
  const cleaned = validateSheetInput(key, patch, true);
  const spreadsheetId = requireSpreadsheetId(key);
  const existing = await readAllSheetRecords(key, { includeDeleted: true, retry: options.retry });
  let attempts = existing.attempts;

  const current = existing.records.find((r) => r.id === id);
  if (!current || !current.rowNumber) {
    throw new GoogleSheetsNotFoundError(key, id);
  }

  const strategy: ConflictStrategy = options.conflictStrategy ?? "reject";
  const hasVersionConflict =
    options.expectedVersion !== undefined && current.version !== options.expectedVersion;
  const hasTimestampConflict =
    Boolean(options.expectedUpdatedAt) &&
    Boolean(current.updatedAt) &&
    current.updatedAt > options.expectedUpdatedAt!;

  if (hasVersionConflict || hasTimestampConflict) {
    const conflict = recordSyncConflict({
      sheetKey: key,
      recordId: id,
      direction: "crm_to_sheet",
      crmVersion: options.expectedVersion ?? current.version,
      sheetVersion: current.version,
      crmUpdatedAt: options.expectedUpdatedAt || new Date().toISOString(),
      sheetUpdatedAt: current.updatedAt,
      crmData: cleaned,
      sheetData: toStringMap(current),
    });

    if (strategy === "sheet_wins") {
      updateMirrorRecord(key, current);
      recordSyncEvent({
        sheetKey: key,
        direction: "crm_to_sheet",
        action: "update",
        recordId: id,
        status: "conflict",
        attempts,
        message: `Conflict detected on ${id}; kept Google Sheet version ${current.version} (sheet_wins).`,
      });
      return { record: current, attempts, conflictResolved: "sheet_wins" };
    }

    if (strategy === "reject") {
      recordSyncEvent({
        sheetKey: key,
        direction: "crm_to_sheet",
        action: "update",
        recordId: id,
        status: "conflict",
        attempts,
        message: `Conflict detected on ${id}: expected v${options.expectedVersion ?? "?"}, found v${current.version}.`,
      });
      throw new GoogleSheetsConflictError({
        sheetKey: key,
        recordId: id,
        expectedVersion: options.expectedVersion,
        actualVersion: current.version,
        actualUpdatedAt: current.updatedAt,
        serverRecord: current,
        conflictId: conflict.id,
      });
    }
  }

  const now = new Date().toISOString();
  const next: SheetRecord = {
    ...current,
    ...cleaned,
    id: current.id,
    version: current.version + 1,
    createdAt: current.createdAt || now,
    updatedAt: now,
    syncSource: options.syncSource || "CRM",
    lastSyncedAt: now,
    rowNumber: current.rowNumber,
  };

  if (key === "credentials") {
    assertSafeCredentialPayload(next);
  }

  const write = await writeSheetValues(
    spreadsheetId,
    rowRange(key, current.rowNumber),
    [serializeRecord(key, next)],
    options.retry,
  );
  attempts += write.attempts;

  rememberCrmPush(key, next.id, next);
  updateMirrorRecord(key, next);
  recordSyncEvent({
    sheetKey: key,
    direction: "crm_to_sheet",
    action: "update",
    recordId: next.id,
    status: "ok",
    attempts,
    message: `Updated ${next.id} (v${next.version}) in ${SHEET_DEFINITIONS[key].label}.`,
  });

  return {
    record: next,
    attempts,
    ...(hasVersionConflict || hasTimestampConflict ? { conflictResolved: strategy } : {}),
  };
}

export async function softDeleteSheetRecord(
  key: SheetKey,
  id: string,
  options: { expectedVersion?: number; syncSource?: string; retry?: RetryOptions } = {},
): Promise<{ record: SheetRecord; attempts: number }> {
  const spreadsheetId = requireSpreadsheetId(key);
  const existing = await readAllSheetRecords(key, { includeDeleted: true, retry: options.retry });
  let attempts = existing.attempts;

  const current = existing.records.find((r) => r.id === id);
  if (!current || !current.rowNumber) {
    throw new GoogleSheetsNotFoundError(key, id);
  }

  if (options.expectedVersion !== undefined && current.version !== options.expectedVersion) {
    const conflict = recordSyncConflict({
      sheetKey: key,
      recordId: id,
      direction: "crm_to_sheet",
      crmVersion: options.expectedVersion,
      sheetVersion: current.version,
      crmUpdatedAt: new Date().toISOString(),
      sheetUpdatedAt: current.updatedAt,
      crmData: { deletedAt: new Date().toISOString() },
      sheetData: toStringMap(current),
    });
    throw new GoogleSheetsConflictError({
      sheetKey: key,
      recordId: id,
      expectedVersion: options.expectedVersion,
      actualVersion: current.version,
      actualUpdatedAt: current.updatedAt,
      serverRecord: current,
      conflictId: conflict.id,
    });
  }

  const now = new Date().toISOString();
  const archived: SheetRecord = {
    ...current,
    status: current.status === "CANCELLED" ? "CANCELLED" : "ARCHIVED",
    deletedAt: now,
    version: current.version + 1,
    updatedAt: now,
    syncSource: options.syncSource || "CRM",
    lastSyncedAt: now,
    rowNumber: current.rowNumber,
  };

  const write = await writeSheetValues(
    spreadsheetId,
    rowRange(key, current.rowNumber),
    [serializeRecord(key, archived)],
    options.retry,
  );
  attempts += write.attempts;

  rememberCrmPush(key, archived.id, archived);
  updateMirrorRecord(key, archived);
  recordSyncEvent({
    sheetKey: key,
    direction: "crm_to_sheet",
    action: "soft_delete",
    recordId: archived.id,
    status: "ok",
    attempts,
    message: `Soft-deleted ${archived.id} in ${SHEET_DEFINITIONS[key].label}.`,
  });

  return { record: archived, attempts };
}

export async function upsertSheetRecordById(
  key: SheetKey,
  id: string,
  data: Record<string, unknown>,
  options: { syncSource?: string; conflictStrategy?: ConflictStrategy; retry?: RetryOptions } = {},
): Promise<{ record: SheetRecord; action: "created" | "updated"; attempts: number }> {
  const init = await ensureSheetInitialized(key, options.retry);
  const existing = await readAllSheetRecords(key, { includeDeleted: true, retry: options.retry });
  const found = existing.records.find((r) => r.id === id);

  if (!found) {
    const created = await createSheetRecord(key, { ...data, id }, {
      syncSource: options.syncSource ?? "CRM",
      retry: options.retry,
    });
    return { record: created.record, action: "created", attempts: init.attempts + existing.attempts + created.attempts };
  }

  const updated = await updateSheetRecord(key, id, data, {
    conflictStrategy: options.conflictStrategy ?? "crm_wins",
    syncSource: options.syncSource ?? "CRM",
    retry: options.retry,
  });
  return { record: updated.record, action: "updated", attempts: init.attempts + existing.attempts + updated.attempts };
}

export async function writeBackRowMetadata(
  key: SheetKey,
  rowNumber: number,
  record: SheetRecord,
  retry?: RetryOptions,
) {
  const spreadsheetId = requireSpreadsheetId(key);
  await writeSheetValues(spreadsheetId, rowRange(key, rowNumber), [serializeRecord(key, record)], retry);
}
