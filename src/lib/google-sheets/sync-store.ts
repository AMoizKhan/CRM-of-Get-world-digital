import "server-only";
import { createHash, randomUUID } from "crypto";
import {
  SHEET_DEFINITIONS,
  SHEET_KEYS,
  getSheetTabName,
  getSpreadsheetId,
  isSheetConfigured,
  type SheetKey,
} from "./config";

export type SyncDirection = "crm_to_sheet" | "sheet_to_crm" | "pull" | "test";
export type SyncEventStatus = "ok" | "conflict" | "error" | "skipped";
export type SheetHealthState = "idle" | "syncing" | "healthy" | "degraded" | "conflict" | "unconfigured";

export interface SheetRecord {
  id: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string;
  syncSource: string;
  lastSyncedAt: string;
  rowNumber?: number;
  [field: string]: string | number | undefined;
}

export interface SyncLogEntry {
  id: string;
  timestamp: string;
  sheetKey: SheetKey;
  direction: SyncDirection;
  action: string;
  recordId?: string;
  status: SyncEventStatus;
  attempts: number;
  message: string;
}

export interface SyncConflict {
  id: string;
  sheetKey: SheetKey;
  recordId: string;
  detectedAt: string;
  direction: SyncDirection;
  crmVersion: number;
  sheetVersion: number;
  crmUpdatedAt: string;
  sheetUpdatedAt: string;
  crmData: Record<string, string>;
  sheetData: Record<string, string>;
  resolved: boolean;
  resolution?: "crm_wins" | "sheet_wins" | "dismissed";
  resolvedAt?: string;
}

export interface SheetSyncState {
  sheetKey: SheetKey;
  label: string;
  state: SheetHealthState;
  lastPushAt: string | null;
  lastPullAt: string | null;
  lastWebhookAt: string | null;
  lastErrorAt: string | null;
  lastError: string | null;
  consecutiveErrors: number;
  recordCount: number;
}

interface RecentPushFingerprint {
  hash: string;
  expiresAt: number;
}

interface SyncStoreData {
  states: Record<SheetKey, SheetSyncState>;
  mirror: Record<SheetKey, Map<string, SheetRecord>>;
  logs: SyncLogEntry[];
  conflicts: SyncConflict[];
  recentPushes: Map<string, RecentPushFingerprint>;
  processedEvents: Map<string, number>;
}

const MAX_LOGS = 200;
const MAX_CONFLICTS = 100;
const LOOP_WINDOW_MS = 15_000;
const EVENT_DEDUPE_TTL_MS = 10 * 60 * 1000;

const globalForSync = globalThis as unknown as {
  __gwdSheetsSyncStore?: SyncStoreData;
};

function createInitialStore(): SyncStoreData {
  const states = {} as Record<SheetKey, SheetSyncState>;
  const mirror = {} as Record<SheetKey, Map<string, SheetRecord>>;
  for (const key of SHEET_KEYS) {
    states[key] = {
      sheetKey: key,
      label: SHEET_DEFINITIONS[key].label,
      state: isSheetConfigured(key) ? "idle" : "unconfigured",
      lastPushAt: null,
      lastPullAt: null,
      lastWebhookAt: null,
      lastErrorAt: null,
      lastError: null,
      consecutiveErrors: 0,
      recordCount: 0,
    };
    mirror[key] = new Map<string, SheetRecord>();
  }
  return {
    states,
    mirror,
    logs: [],
    conflicts: [],
    recentPushes: new Map(),
    processedEvents: new Map(),
  };
}

export function getSyncStore(): SyncStoreData {
  if (!globalForSync.__gwdSheetsSyncStore) {
    globalForSync.__gwdSheetsSyncStore = createInitialStore();
  }
  return globalForSync.__gwdSheetsSyncStore;
}

export function resetSyncStoreForTest() {
  globalForSync.__gwdSheetsSyncStore = createInitialStore();
}

export function computeRecordFingerprint(sheetKey: SheetKey, record: Record<string, unknown>): string {
  const cols = SHEET_DEFINITIONS[sheetKey].columns.filter(
    (col) =>
      col !== "version" &&
      col !== "createdAt" &&
      col !== "updatedAt" &&
      col !== "lastSyncedAt" &&
      col !== "syncSource",
  );
  const canonical: Record<string, string> = {};
  for (const col of cols) {
    const val = record[col];
    canonical[col] = val === undefined || val === null ? "" : String(val).trim();
  }
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export function rememberCrmPush(sheetKey: SheetKey, recordId: string, record: Record<string, unknown>) {
  const store = getSyncStore();
  const key = `${sheetKey}:${recordId}`;
  store.recentPushes.set(key, {
    hash: computeRecordFingerprint(sheetKey, record),
    expiresAt: Date.now() + LOOP_WINDOW_MS,
  });
}

export function isEchoFromRecentCrmPush(
  sheetKey: SheetKey,
  recordId: string,
  incomingRecord: Record<string, unknown>,
): boolean {
  const store = getSyncStore();
  const key = `${sheetKey}:${recordId}`;
  const entry = store.recentPushes.get(key);
  if (!entry) return false;
  if (entry.expiresAt < Date.now()) {
    store.recentPushes.delete(key);
    return false;
  }
  return entry.hash === computeRecordFingerprint(sheetKey, incomingRecord);
}

export function markWebhookEventIfNew(eventId: string): boolean {
  const store = getSyncStore();
  const now = Date.now();
  for (const [id, exp] of store.processedEvents.entries()) {
    if (exp <= now) store.processedEvents.delete(id);
  }
  if (store.processedEvents.has(eventId)) return false;
  store.processedEvents.set(eventId, now + EVENT_DEDUPE_TTL_MS);
  return true;
}

export function updateMirrorRecord(sheetKey: SheetKey, record: SheetRecord) {
  const store = getSyncStore();
  store.mirror[sheetKey].set(record.id, { ...record });
  const activeCount = [...store.mirror[sheetKey].values()].filter((r) => !r.deletedAt).length;
  store.states[sheetKey].recordCount = activeCount;
}

export function replaceMirrorRecords(sheetKey: SheetKey, records: SheetRecord[]) {
  const store = getSyncStore();
  const map = new Map<string, SheetRecord>();
  for (const rec of records) {
    if (rec.id) map.set(rec.id, { ...rec });
  }
  store.mirror[sheetKey] = map;
  store.states[sheetKey].recordCount = records.filter((r) => !r.deletedAt).length;
}

export function getMirrorRecords(sheetKey: SheetKey, includeDeleted = false): SheetRecord[] {
  const store = getSyncStore();
  const list = [...store.mirror[sheetKey].values()];
  return includeDeleted ? list : list.filter((r) => !r.deletedAt);
}

export function getMirrorRecord(sheetKey: SheetKey, recordId: string): SheetRecord | null {
  return getSyncStore().mirror[sheetKey].get(recordId) ?? null;
}

export function recordSyncEvent(entry: Omit<SyncLogEntry, "id" | "timestamp">): SyncLogEntry {
  const store = getSyncStore();
  const full: SyncLogEntry = {
    id: `syn_${randomUUID().slice(0, 12)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  store.logs.unshift(full);
  if (store.logs.length > MAX_LOGS) {
    store.logs.length = MAX_LOGS;
  }

  const state = store.states[entry.sheetKey];
  if (entry.status === "ok") {
    state.consecutiveErrors = 0;
    state.lastError = null;
    const openConflicts = store.conflicts.some((c) => c.sheetKey === entry.sheetKey && !c.resolved);
    state.state = openConflicts ? "conflict" : "healthy";
    if (entry.direction === "crm_to_sheet") state.lastPushAt = full.timestamp;
    if (entry.direction === "pull") state.lastPullAt = full.timestamp;
    if (entry.direction === "sheet_to_crm") state.lastWebhookAt = full.timestamp;
  } else if (entry.status === "conflict") {
    state.state = "conflict";
  } else if (entry.status === "error") {
    state.consecutiveErrors += 1;
    state.lastErrorAt = full.timestamp;
    state.lastError = entry.message;
    state.state = "degraded";
    console.error(`[GoogleSheets:${entry.sheetKey}:${entry.direction}] ${entry.action} failed: ${entry.message}`);
  }

  return full;
}

export function recordSyncConflict(
  conflict: Omit<SyncConflict, "id" | "detectedAt" | "resolved">,
): SyncConflict {
  const store = getSyncStore();
  const entry: SyncConflict = {
    id: `cnf_${randomUUID().slice(0, 12)}`,
    detectedAt: new Date().toISOString(),
    resolved: false,
    ...conflict,
  };
  store.conflicts.unshift(entry);
  if (store.conflicts.length > MAX_CONFLICTS) {
    store.conflicts.length = MAX_CONFLICTS;
  }
  store.states[conflict.sheetKey].state = "conflict";
  console.warn(
    `[GoogleSheets:Conflict] ${conflict.sheetKey}/${conflict.recordId} crmV=${conflict.crmVersion} sheetV=${conflict.sheetVersion}`,
  );
  return entry;
}

export function markConflictResolved(
  conflictId: string,
  resolution: "crm_wins" | "sheet_wins" | "dismissed",
): SyncConflict | null {
  const store = getSyncStore();
  const target = store.conflicts.find((c) => c.id === conflictId);
  if (!target) return null;
  target.resolved = true;
  target.resolution = resolution;
  target.resolvedAt = new Date().toISOString();

  const stillOpen = store.conflicts.some((c) => c.sheetKey === target.sheetKey && !c.resolved);
  if (!stillOpen && store.states[target.sheetKey].state === "conflict") {
    store.states[target.sheetKey].state = isSheetConfigured(target.sheetKey) ? "healthy" : "unconfigured";
  }
  return target;
}

function maskSpreadsheetId(id: string | null): string | null {
  if (!id) return null;
  if (id.length <= 10) return "***";
  return `${id.slice(0, 5)}...${id.slice(-4)}`;
}

export function getSyncStatusSnapshot(includeDetails = true) {
  const store = getSyncStore();
  const sheets = SHEET_KEYS.map((key) => {
    const state = store.states[key];
    const configured = isSheetConfigured(key);
    const openConflicts = store.conflicts.filter((c) => c.sheetKey === key && !c.resolved).length;
    return {
      ...state,
      state: configured ? state.state : ("unconfigured" as SheetHealthState),
      configured,
      tabName: getSheetTabName(key),
      spreadsheetIdPreview: maskSpreadsheetId(getSpreadsheetId(key)),
      openConflicts,
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    sheets,
    openConflictsCount: store.conflicts.filter((c) => !c.resolved).length,
    ...(includeDetails
      ? {
          conflicts: store.conflicts.filter((c) => !c.resolved),
          recentLogs: store.logs.slice(0, 50),
        }
      : {}),
  };
}
