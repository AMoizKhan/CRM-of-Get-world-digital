import "dotenv/config";
import { generateKeyPairSync } from "crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { db } from "@/lib/db";
import {
  clearAccessTokenCache,
  getSyncStatusSnapshot,
  listSheetRecords,
  processSheetWebhookEvent,
  pushSoftDeleteToGoogleSheet,
  resetSyncStoreForTest,
  resolveSyncConflict,
  syncClientToSheet,
} from "./index";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const TEST_PEM = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const SHARED_SPREADSHEET_ID = "sheet_shared_e2e_supabase_test";
const TEST_EMAIL_PREFIX = "sheets-e2e-sync-";

function createInMemoryGoogleSheetsFetch() {
  const tabs = new Map<string, string[][]>();

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method || "GET").toUpperCase();

    if (url.includes("oauth2.googleapis.com/token")) {
      return new Response(JSON.stringify({ access_token: "e2e-token", expires_in: 3600 }), { status: 200 });
    }

    const parsed = new URL(url);
    const match = parsed.pathname.match(/^\/v4\/spreadsheets\/([^/]+)(.*)$/);
    if (!match) return new Response(JSON.stringify({ error: { message: "Not found" } }), { status: 404 });

    const spreadsheetId = decodeURIComponent(match[1]);
    const rest = match[2] || "";

    if (rest === "" && method === "GET") {
      return new Response(
        JSON.stringify({
          spreadsheetId,
          properties: { title: "GetWorld CRM Shared Sheet" },
          sheets: [
            { properties: { sheetId: 1, title: "Company" } },
            { properties: { sheetId: 2, title: "Clients" } },
            { properties: { sheetId: 3, title: "Credentials" } },
            { properties: { sheetId: 4, title: "Projects" } },
            { properties: { sheetId: 5, title: "Finance" } },
          ],
        }),
        { status: 200 },
      );
    }

    const valuesMatch = rest.match(/^\/values\/([^:]+)(?::(append))?$/);
    if (valuesMatch) {
      const range = decodeURIComponent(valuesMatch[1]);
      const action = valuesMatch[2];
      const [rawTab, a1] = range.split("!");
      const tab = rawTab.replace(/^'|'$/g, "");
      const key = `${spreadsheetId}:${tab}`;
      const rows = tabs.get(key) ?? [];

      if (method === "GET") {
        if (a1 && /^A1:/.test(a1)) {
          return new Response(JSON.stringify({ range, values: rows.length ? [rows[0]] : [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ range, values: rows.map((r) => [...r]) }), { status: 200 });
      }

      const body = init?.body ? JSON.parse(String(init.body)) : {};
      const incoming: string[][] = body.values || [];

      if (method === "POST" && action === "append") {
        const startRow = rows.length + 1;
        for (const r of incoming) rows.push(r.map((c) => String(c ?? "")));
        tabs.set(key, rows);
        return new Response(
          JSON.stringify({ updates: { updatedRange: `'${tab}'!A${startRow}:Z${rows.length}`, updatedRows: incoming.length } }),
          { status: 200 },
        );
      }

      if (method === "PUT") {
        const rowMatch = a1?.match(/^[A-Z]+(\d+)/);
        const startIdx = rowMatch ? Number.parseInt(rowMatch[1], 10) - 1 : 0;
        while (rows.length < startIdx + incoming.length) rows.push([]);
        incoming.forEach((r, i) => {
          rows[startIdx + i] = r.map((c) => String(c ?? ""));
        });
        tabs.set(key, rows);
        return new Response(JSON.stringify({ updatedRange: range, updatedRows: incoming.length }), { status: 200 });
      }
    }

    return new Response(JSON.stringify({ error: { message: `Unhandled ${method} ${url}` } }), { status: 400 });
  };

  return { fetchImpl };
}

describe("End-to-End Two-Way Sync (Supabase CRM <-> Google Sheets)", () => {
  const savedEnv: Record<string, string | undefined> = {};
  const createdClientIds: string[] = [];

  beforeAll(() => {
    for (const key of [
      "GOOGLE_SERVICE_ACCOUNT_EMAIL",
      "GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY",
      "GOOGLE_SERVICE_ACCOUNT_JSON",
      "GOOGLE_SERVICE_ACCOUNT_JSON_BASE64",
      "GOOGLE_SPREADSHEET_ID",
      "GOOGLE_SHEET_CLIENTS_ID",
      "GOOGLE_SHEET_COMPANY_ID",
      "GOOGLE_SHEET_PROJECTS_ID",
      "GOOGLE_SHEET_FINANCE_ID",
      "GOOGLE_SHEET_CREDENTIALS_ID",
    ]) {
      savedEnv[key] = process.env[key];
    }
  });

  beforeEach(() => {
    delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON_BASE64;
    delete process.env.GOOGLE_SHEET_CLIENTS_ID;
    delete process.env.GOOGLE_SHEET_COMPANY_ID;
    delete process.env.GOOGLE_SHEET_PROJECTS_ID;
    delete process.env.GOOGLE_SHEET_FINANCE_ID;
    delete process.env.GOOGLE_SHEET_CREDENTIALS_ID;

    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = "e2e-sync@getworld.iam.gserviceaccount.com";
    process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY = TEST_PEM;
    process.env.GOOGLE_SPREADSHEET_ID = SHARED_SPREADSHEET_ID;

    clearAccessTokenCache();
    resetSyncStoreForTest();
  });

  afterAll(async () => {
    if (createdClientIds.length > 0) {
      await db.client.deleteMany({ where: { id: { in: createdClientIds } } });
    }
    await db.client.deleteMany({ where: { email: { startsWith: TEST_EMAIL_PREFIX } } });
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("synchronizes creates, updates, deduplication, conflict protection, and soft deletes in both directions with live Supabase", async () => {
    const mock = createInMemoryGoogleSheetsFetch();
    const retry = { fetchImpl: mock.fetchImpl, baseDelayMs: 0 };
    const origFetch = globalThis.fetch;
    globalThis.fetch = mock.fetchImpl;

    try {
      // 1. CRM (Supabase) -> Google Sheet: Create, Update, Soft Delete
      const email1 = `${TEST_EMAIL_PREFIX}${Date.now()}-1@example.com`;
      const crmClient = await db.client.create({
        data: {
          name: "Orbit Media",
          companyName: "Orbit Media LLC",
          email: email1,
          phone: "+1-555-0101",
          type: "COMPANY",
          status: "ACTIVE",
        },
      });
      createdClientIds.push(crmClient.id);

      const pushCreate = await syncClientToSheet(crmClient);
      expect(pushCreate.synced).toBe(true);
      expect(pushCreate.action).toBe("created");

      const updatedCrmClient = await db.client.update({
        where: { id: crmClient.id },
        data: { name: "Orbit Media International", city: "Dubai" },
      });
      const pushUpdate = await syncClientToSheet(updatedCrmClient);
      expect(pushUpdate.synced).toBe(true);
      expect(pushUpdate.action).toBe("updated");

      const sheetClients = await listSheetRecords("clients", {}, retry);
      expect(sheetClients.total).toBe(1);
      expect(sheetClients.items[0].name).toBe("Orbit Media International");
      expect(sheetClients.items[0].city).toBe("Dubai");

      // 2. Google Sheet -> CRM (Supabase): Manual new row without ID creates real Supabase record
      const email2 = `${TEST_EMAIL_PREFIX}${Date.now()}-2@example.com`;
      const webhookCreate = await processSheetWebhookEvent(
        {
          eventId: `evt_create_${Date.now()}`,
          spreadsheetId: SHARED_SPREADSHEET_ID,
          tabName: "Clients",
          eventType: "create",
          records: [
            {
              rowNumber: 3,
              data: {
                name: "Sheet Created Co",
                companyName: "Sheet Created Co",
                email: email2,
                phone: "+1-555-0202",
                status: "PROSPECT",
              },
            },
          ],
        },
        { retry, persistToDb: true },
      );
      expect(webhookCreate.ok).toBe(true);
      expect(webhookCreate.processed).toBe(1);
      expect(webhookCreate.assignedIds).toHaveLength(1);
      const sheetCreatedId = webhookCreate.assignedIds[0].id;
      createdClientIds.push(sheetCreatedId);

      const dbCreated = await db.client.findUnique({ where: { id: sheetCreatedId } });
      expect(dbCreated).not.toBeNull();
      expect(dbCreated?.name).toBe("Sheet Created Co");
      expect(dbCreated?.status).toBe("PROSPECT");

      // 3. Duplicate prevention: Sheet row with no ID but same email updates existing Supabase client (no duplicate!)
      const webhookDedupe = await processSheetWebhookEvent(
        {
          eventId: `evt_dedupe_${Date.now()}`,
          spreadsheetId: SHARED_SPREADSHEET_ID,
          tabName: "Clients",
          eventType: "edit",
          editedAt: new Date(Date.now() + 5_000).toISOString(),
          records: [
            {
              rowNumber: 3,
              data: {
                name: "Sheet Created Co Renamed",
                companyName: "Sheet Created Co",
                email: email2,
                phone: "+1-555-0299",
                status: "ACTIVE",
              },
            },
          ],
        },
        { retry, persistToDb: true },
      );
      expect(webhookDedupe.processed).toBe(1);
      const matchingByEmail = await db.client.findMany({ where: { email: email2 } });
      expect(matchingByEmail).toHaveLength(1);
      expect(matchingByEmail[0].id).toBe(sheetCreatedId);
      expect(matchingByEmail[0].name).toBe("Sheet Created Co Renamed");
      expect(matchingByEmail[0].status).toBe("ACTIVE");

      // 4. Conflict protection: newer CRM edit must NOT be overwritten by older Sheet edit
      await db.client.update({
        where: { id: sheetCreatedId },
        data: { name: "Newer CRM Name" },
      });

      const staleEdit = await processSheetWebhookEvent(
        {
          eventId: `evt_stale_${Date.now()}`,
          spreadsheetId: SHARED_SPREADSHEET_ID,
          tabName: "Clients",
          eventType: "edit",
          editedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
          records: [
            {
              rowNumber: 3,
              data: {
                id: sheetCreatedId,
                name: "Stale Older Sheet Name",
                email: email2,
                status: "ACTIVE",
                updatedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
              },
            },
          ],
        },
        { retry, persistToDb: true },
      );
      expect(staleEdit.conflicts).toBe(1);
      expect(staleEdit.processed).toBe(0);

      const stillNewer = await db.client.findUnique({ where: { id: sheetCreatedId } });
      expect(stillNewer?.name).toBe("Newer CRM Name");

      // 5. Conflict resolution (sheet_wins) persists accepted Sheet value into Supabase
      const statusSnap = getSyncStatusSnapshot(true);
      expect(statusSnap.openConflictsCount).toBe(1);
      const conflictId = statusSnap.conflicts![0].id;
      await resolveSyncConflict(conflictId, "sheet_wins", { retry, persistToDb: true });

      const afterResolve = await db.client.findUnique({ where: { id: sheetCreatedId } });
      expect(afterResolve?.name).toBe("Stale Older Sheet Name");
      expect(getSyncStatusSnapshot(true).openConflictsCount).toBe(0);

      // 6. Soft delete both ways (Sheet -> Supabase AND CRM -> Sheet)
      const sheetDelete = await processSheetWebhookEvent(
        {
          eventId: `evt_del_${Date.now()}`,
          spreadsheetId: SHARED_SPREADSHEET_ID,
          tabName: "Clients",
          eventType: "delete",
          editedAt: new Date(Date.now() + 60_000).toISOString(),
          records: [
            {
              rowNumber: 3,
              data: { id: sheetCreatedId, name: "Stale Older Sheet Name", email: email2 },
            },
          ],
        },
        { retry, persistToDb: true },
      );
      expect(sheetDelete.processed).toBe(1);
      const archivedInDb = await db.client.findUnique({ where: { id: sheetCreatedId } });
      expect(archivedInDb?.status).toBe("ARCHIVED");
      expect(archivedInDb?.deletedAt).not.toBeNull();

      const crmSoftDelete = await pushSoftDeleteToGoogleSheet("clients", crmClient.id, { retry });
      expect(crmSoftDelete.synced).toBe(true);
      expect(crmSoftDelete.action).toBe("soft_deleted");
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
