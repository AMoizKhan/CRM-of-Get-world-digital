import { generateKeyPairSync, createVerify } from "crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ROLE_PERMISSIONS } from "@/lib/permissions/catalog";
import type { CurrentUser } from "@/types/auth";
import {
  GoogleSheetsConflictError,
  GoogleSheetsDuplicateError,
  SHEET_KEYS,
  assertSafeCredentialPayload,
  clearAccessTokenCache,
  computeWebhookSignature,
  createServiceAccountJwt,
  createSheetRecord,
  getMirrorRecord,
  getSheetRecordById,
  getSyncStatusSnapshot,
  hasSheetPermission,
  listSheetRecords,
  loadServiceAccountCredentials,
  processSheetWebhookEvent,
  pushSoftDeleteToGoogleSheet,
  resetSyncStoreForTest,
  resolveSyncConflict,
  softDeleteSheetRecord,
  syncClientToSheet,
  syncCompanyToSheet,
  syncExpenseToSheet,
  syncInvoiceToSheet,
  syncPaymentToSheet,
  syncProjectToSheet,
  testAllSheetConnections,
  updateSheetRecord,
  verifyWebhookAuth,
} from "./index";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

const SPREADSHEET_IDS = {
  company: "sheet_company_101",
  clients: "sheet_clients_102",
  leads: "sheet_leads_107",
  users: "sheet_users_108",
  credentials: "sheet_credentials_103",
  projects: "sheet_projects_104",
  finance: "sheet_finance_105",
  outreach: "sheet_outreach_106",
} as const;

const WEBHOOK_SECRET = "gwd-test-webhook-secret-9988776655";

function createFakeGoogleSheetsFetch(options: { failFirstCalls?: number[] } = {}) {
  const books = new Map<string, { title: string; tabs: Map<string, string[][]> }>();
  for (const [key, id] of Object.entries(SPREADSHEET_IDS)) {
    books.set(id, { title: `GetWorld ${key}`, tabs: new Map() });
  }

  let apiCallCount = 0;
  const failQueue = [...(options.failFirstCalls ?? [])];

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();

    if (url.startsWith("https://oauth2.googleapis.com/token")) {
      return new Response(JSON.stringify({ access_token: "test-access-token", expires_in: 3600 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    apiCallCount += 1;
    if (failQueue.length > 0) {
      const nextStatus = failQueue.shift()!;
      if (nextStatus >= 400) {
        return new Response(JSON.stringify({ error: { message: `Simulated ${nextStatus}` } }), {
          status: nextStatus,
          headers: { "Content-Type": "application/json" },
        });
      }
    }

    const match = url.match(/\/v4\/spreadsheets\/([^/?:]+)(.*)/);
    if (!match) {
      return new Response("Not found", { status: 404 });
    }
    const spreadsheetId = decodeURIComponent(match[1]);
    const rest = match[2];
    const book = books.get(spreadsheetId);
    if (!book) {
      return new Response(JSON.stringify({ error: { message: "Spreadsheet not found" } }), { status: 404 });
    }

    const method = (init?.method || "GET").toUpperCase();

    // Metadata
    if (method === "GET" && rest.startsWith("?fields=")) {
      return new Response(
        JSON.stringify({
          spreadsheetId,
          properties: { title: book.title },
          sheets: [...book.tabs.keys()].map((title, idx) => ({ properties: { sheetId: idx + 1, title } })),
        }),
        { status: 200 },
      );
    }

    // batchUpdate -> addSheet
    if (method === "POST" && rest.startsWith(":batchUpdate")) {
      const body = JSON.parse(String(init?.body || "{}")) as {
        requests?: { addSheet?: { properties?: { title?: string } } }[];
      };
      for (const req of body.requests ?? []) {
        const title = req.addSheet?.properties?.title;
        if (title && !book.tabs.has(title)) book.tabs.set(title, []);
      }
      return new Response(JSON.stringify({ spreadsheetId }), { status: 200 });
    }

    // values/:append
    const appendMatch = rest.match(/^\/values\/([^:?]+):append/);
    if (method === "POST" && appendMatch) {
      const range = decodeURIComponent(appendMatch[1]);
      const tab = range.split("!")[0].replace(/^'|'$/g, "");
      if (!book.tabs.has(tab)) book.tabs.set(tab, []);
      const rows = book.tabs.get(tab)!;
      const body = JSON.parse(String(init?.body || "{}")) as { values: string[][] };
      const startRow = rows.length + 1;
      for (const r of body.values) rows.push([...r]);
      return new Response(
        JSON.stringify({ updates: { updatedRange: `'${tab}'!A${startRow}:Z${rows.length}` } }),
        { status: 200 },
      );
    }

    // values GET / PUT
    const valMatch = rest.match(/^\/values\/([^?]+)/);
    if (valMatch) {
      const range = decodeURIComponent(valMatch[1]);
      const [rawTab, cellPart = "A:Z"] = range.split("!");
      const tab = rawTab.replace(/^'|'$/g, "");
      if (!book.tabs.has(tab)) book.tabs.set(tab, []);
      const rows = book.tabs.get(tab)!;

      const rowRangeMatch = cellPart.match(/^[A-Z]+(\d+):[A-Z]+(\d+)$/);

      if (method === "GET") {
        if (rowRangeMatch) {
          const r1 = Number(rowRangeMatch[1]) - 1;
          const r2 = Number(rowRangeMatch[2]);
          return new Response(JSON.stringify({ values: rows.slice(r1, r2) }), { status: 200 });
        }
        return new Response(JSON.stringify({ values: rows }), { status: 200 });
      }

      if (method === "PUT") {
        const body = JSON.parse(String(init?.body || "{}")) as { values: string[][] };
        const targetRow = rowRangeMatch ? Number(rowRangeMatch[1]) - 1 : 0;
        while (rows.length <= targetRow) rows.push([]);
        rows[targetRow] = [...body.values[0]];
        return new Response(JSON.stringify({ updatedRange: range }), { status: 200 });
      }
    }

    return new Response("Unhandled mock endpoint", { status: 400 });
  };

  return { fetchImpl, books, getApiCallCount: () => apiCallCount };
}

function makeUser(role: "SUPER_ADMIN" | "ADMIN" | "TEAM_MEMBER"): CurrentUser {
  return {
    id: `user-${role.toLowerCase()}`,
    name: role,
    email: `${role.toLowerCase()}@getworld.digital`,
    phone: null,
    designation: null,
    department: null,
    status: "ACTIVE",
    roleId: `role-${role.toLowerCase()}`,
    role,
    permissions: [...ROLE_PERMISSIONS[role]],
    timezone: "UTC",
  };
}

const originalEnv = { ...process.env };

beforeEach(() => {
  process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = "crm-sync@getworld-crm.iam.gserviceaccount.com";
  process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY = privateKey.replace(/\n/g, "\\n");
  process.env.GOOGLE_SHEET_COMPANY_ID = SPREADSHEET_IDS.company;
  process.env.GOOGLE_SHEET_CLIENTS_ID = SPREADSHEET_IDS.clients;
  process.env.GOOGLE_SHEET_LEADS_ID = SPREADSHEET_IDS.leads;
  process.env.GOOGLE_SHEET_USERS_ID = SPREADSHEET_IDS.users;
  process.env.GOOGLE_SHEET_CREDENTIALS_ID = SPREADSHEET_IDS.credentials;
  process.env.GOOGLE_SHEET_PROJECTS_ID = SPREADSHEET_IDS.projects;
  process.env.GOOGLE_SHEET_FINANCE_ID = SPREADSHEET_IDS.finance;
  process.env.GOOGLE_SHEET_OUTREACH_ID = SPREADSHEET_IDS.outreach;
  process.env.GOOGLE_SHEETS_WEBHOOK_SECRET = WEBHOOK_SECRET;
  clearAccessTokenCache();
  resetSyncStoreForTest();
});

afterEach(() => {
  process.env = { ...originalEnv };
  clearAccessTokenCache();
  resetSyncStoreForTest();
});

describe("Google Sheets Service Account Auth & 5-Spreadsheet Connectivity", () => {
  it("signs a valid RS256 JWT assertion with the Service Account private key", () => {
    const creds = loadServiceAccountCredentials();
    const jwt = createServiceAccountJwt(creds);
    const [headerB64, payloadB64, sigB64] = jwt.split(".");
    expect(headerB64).toBeTruthy();
    expect(payloadB64).toBeTruthy();
    expect(sigB64).toBeTruthy();

    const verifier = createVerify("RSA-SHA256");
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const sigBuf = Buffer.from(sigB64.replace(/-/g, "+").replace(/_/g, "/"), "base64");
    expect(verifier.verify(publicKey, sigBuf)).toBe(true);
  });

  it("connects to and initializes all 5 independent spreadsheets", async () => {
    const mock = createFakeGoogleSheetsFetch();
    const report = await testAllSheetConnections({ retry: { fetchImpl: mock.fetchImpl, baseDelayMs: 0 } });
    expect(report.ok).toBe(true);
    expect(report.results).toHaveLength(SHEET_KEYS.length);
    expect(report.results.map((r) => r.sheetKey)).toEqual([...SHEET_KEYS]);
    for (const res of report.results) {
      expect(res.configured).toBe(true);
      expect(res.connected).toBe(true);
      expect(res.headersReady).toBe(true);
    }
  });

  it("retries transient 429 and 503 API errors cleanly", async () => {
    const mock = createFakeGoogleSheetsFetch({ failFirstCalls: [429, 503] });
    const created = await createSheetRecord(
      "clients",
      { name: "Acme Corp", email: "hello@acme.com", status: "ACTIVE", type: "COMPANY" },
      { retry: { fetchImpl: mock.fetchImpl, maxAttempts: 4, baseDelayMs: 1 } },
    );
    expect(created.record.id).toMatch(/^cli_/);
    expect(created.attempts).toBeGreaterThanOrEqual(3);
  });
});

describe("Complete CRUD, Deduplication, Search/Filter, Soft Delete & Conflict Detection", () => {
  it("supports create, read, search/filter, update, duplicate prevention, conflict detection, and soft delete", async () => {
    const mock = createFakeGoogleSheetsFetch();
    const retry = { fetchImpl: mock.fetchImpl, baseDelayMs: 0 };

    // Create two clients
    const c1 = await createSheetRecord(
      "clients",
      { id: "cli_alpha", name: "Alpha Labs", companyName: "Alpha LLC", email: "a@alpha.io", status: "ACTIVE" },
      { retry },
    );
    await createSheetRecord(
      "clients",
      { id: "cli_beta", name: "Beta Studio", companyName: "Beta Co", email: "b@beta.io", status: "PROSPECT" },
      { retry },
    );

    // Duplicate ID must be rejected
    await expect(
      createSheetRecord("clients", { id: "cli_alpha", name: "Duplicate Alpha" }, { retry }),
    ).rejects.toThrow(GoogleSheetsDuplicateError);

    // Search & filter
    const activeOnly = await listSheetRecords("clients", { status: "ACTIVE" }, retry);
    expect(activeOnly.total).toBe(1);
    expect(activeOnly.items[0].id).toBe("cli_alpha");

    const searched = await listSheetRecords("clients", { q: "studio" }, retry);
    expect(searched.total).toBe(1);
    expect(searched.items[0].id).toBe("cli_beta");

    // Update with optimistic lock
    const updated = await updateSheetRecord(
      "clients",
      c1.record.id,
      { city: "Austin", country: "USA" },
      { expectedVersion: 1, retry },
    );
    expect(updated.record.version).toBe(2);
    expect(updated.record.city).toBe("Austin");

    // Stale expectedVersion triggers conflict error and logs conflict
    await expect(
      updateSheetRecord("clients", c1.record.id, { city: "Dallas" }, { expectedVersion: 1, retry }),
    ).rejects.toThrow(GoogleSheetsConflictError);

    const statusWithConflict = getSyncStatusSnapshot(true);
    expect(statusWithConflict.openConflictsCount).toBe(1);
    const conflictId = statusWithConflict.conflicts![0].id;

    // Resolve conflict
    const resolved = await resolveSyncConflict(conflictId, "crm_wins", { retry });
    expect(resolved?.resolved).toBe(true);
    expect(getSyncStatusSnapshot(true).openConflictsCount).toBe(0);

    // Soft delete hides record from default reads but retains row when includeDeleted=true
    await softDeleteSheetRecord("clients", "cli_beta", { retry });
    const afterDelete = await listSheetRecords("clients", {}, retry);
    expect(afterDelete.total).toBe(1);

    const hidden = await getSheetRecordById("clients", "cli_beta", { retry });
    expect(hidden.record).toBeNull();

    const archived = await getSheetRecordById("clients", "cli_beta", { includeDeleted: true, retry });
    expect(archived.record?.deletedAt).toBeTruthy();
    expect(archived.record?.status).toBe("ARCHIVED");
  });
});

describe("Credentials Spreadsheet Secret-Reference Guard", () => {
  it("blocks raw passwords, API keys, JWTs, and private keys while allowing vault references", async () => {
    const mock = createFakeGoogleSheetsFetch();
    const retry = { fetchImpl: mock.fetchImpl, baseDelayMs: 0 };

    expect(() => assertSafeCredentialPayload({ serviceName: "Stripe", password: "raw-password" })).toThrow();
    expect(() =>
      assertSafeCredentialPayload({ serviceName: "Stripe", secretRef: "sk_live_not_a_uri" }),
    ).toThrow();
    expect(() =>
      assertSafeCredentialPayload({
        serviceName: "OpenAI",
        secretRef: "vault://prod/openai",
        notes: "sk-proj-1234567890abcdefghij",
      }),
    ).toThrow();

    const valid = await createSheetRecord(
      "credentials",
      {
        serviceName: "Stripe Billing",
        environment: "production",
        username: "ops@getworld.digital",
        secretRef: "gcp-sm://getworld-prod/stripe-api-key",
        vaultProvider: "Google Secret Manager",
      },
      { retry },
    );
    expect(valid.record.id).toMatch(/^crd_/);
    expect(valid.record.secretRef).toBe("gcp-sm://getworld-prod/stripe-api-key");
  });
});

describe("Two-Way Automatic Synchronization (CRM <-> Google Sheets)", () => {
  it("pushes Company, Clients, Projects, and Finance (Invoice/Payment/Expense) from CRM to Sheets", async () => {
    const mock = createFakeGoogleSheetsFetch();
    const retry = { fetchImpl: mock.fetchImpl, baseDelayMs: 0 };

    const originalFetch = globalThis.fetch;
    globalThis.fetch = mock.fetchImpl;
    try {
      const companyRes = await syncCompanyToSheet({ id: "default", companyName: "GetWorld Digital", currency: "USD" });
      const clientRes = await syncClientToSheet({ id: "cli_1", name: "Nova Corp", status: "ACTIVE" });
      const projectRes = await syncProjectToSheet({ id: "prj_1", code: "GW-0001", name: "Web Portal", clientId: "cli_1" });
      const invoiceRes = await syncInvoiceToSheet({ id: "inv_1", number: "GWD-0001", clientId: "cli_1", total: "5000.00", balanceDue: "5000.00", status: "SENT" });
      const paymentRes = await syncPaymentToSheet({ id: "pay_1", reference: "PAY-0001", clientId: "cli_1", amount: "2500.00", status: "COMPLETED" });
      const expenseRes = await syncExpenseToSheet({ id: "exp_1", title: "Cloud Hosting", category: "HOSTING", amount: "200.00" });

      expect(companyRes.synced).toBe(true);
      expect(clientRes.synced).toBe(true);
      expect(projectRes.synced).toBe(true);
      expect(invoiceRes.synced).toBe(true);
      expect(paymentRes.synced).toBe(true);
      expect(expenseRes.synced).toBe(true);

      // Re-syncing same ID updates in place without duplicates
      const clientUpdate = await syncClientToSheet({ id: "cli_1", name: "Nova Corp Updated", status: "ACTIVE" });
      expect(clientUpdate.action).toBe("updated");
      const allClients = await listSheetRecords("clients", {}, retry);
      expect(allClients.total).toBe(1);
      expect(allClients.items[0].name).toBe("Nova Corp Updated");

      // Soft delete sync
      const delRes = await pushSoftDeleteToGoogleSheet("finance", "exp_1", { retry });
      expect(delRes.synced).toBe(true);
      expect(delRes.action).toBe("soft_deleted");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("verifies signed Apps Script webhooks, assigns IDs to manual Sheet rows, prevents loops, and detects conflicts", async () => {
    const mock = createFakeGoogleSheetsFetch();
    const retry = { fetchImpl: mock.fetchImpl, baseDelayMs: 0 };

    // First initialize Clients sheet
    await createSheetRecord(
      "clients",
      { id: "cli_sync_1", name: "Sync Client", status: "ACTIVE" },
      { retry },
    );

    // 1. Verify HMAC-SHA256 signature & replay protection
    const body = JSON.stringify({ test: true });
    const nowTs = String(Date.now());
    const validSig = `sha256=${computeWebhookSignature(WEBHOOK_SECRET, nowTs, body)}`;
    expect(
      verifyWebhookAuth({ rawBody: body, signatureHeader: validSig, timestampHeader: nowTs, authorizationHeader: null }).ok,
    ).toBe(true);
    expect(
      verifyWebhookAuth({ rawBody: body, signatureHeader: "sha256=bad", timestampHeader: nowTs, authorizationHeader: null }).ok,
    ).toBe(false);
    const oldTs = String(Date.now() - 10 * 60 * 1000);
    expect(
      verifyWebhookAuth({
        rawBody: body,
        signatureHeader: computeWebhookSignature(WEBHOOK_SECRET, oldTs, body),
        timestampHeader: oldTs,
        authorizationHeader: null,
      }).ok,
    ).toBe(false);

    // 2. Echo from recent CRM push must be skipped (loop prevention)
    const echo = await processSheetWebhookEvent(
      {
        eventId: "evt_echo_1",
        spreadsheetId: SPREADSHEET_IDS.clients,
        sheetKey: "clients",
        eventType: "edit",
        records: [
          {
            rowNumber: 2,
            data: { id: "cli_sync_1", name: "Sync Client", status: "ACTIVE" },
          },
        ],
      },
      { retry },
    );
    expect(echo.processed).toBe(0);
    expect(echo.skipped).toBe(1);

    // 3. Manual edit in Google Sheet syncs into CRM mirror
    const edited = await processSheetWebhookEvent(
      {
        eventId: "evt_edit_2",
        spreadsheetId: SPREADSHEET_IDS.clients,
        sheetKey: "clients",
        eventType: "edit",
        records: [
          {
            rowNumber: 2,
            data: { id: "cli_sync_1", name: "Sync Client Edited in Sheet", status: "ACTIVE", version: "1" },
          },
        ],
      },
      { retry },
    );
    expect(edited.processed).toBe(1);
    expect(getMirrorRecord("clients", "cli_sync_1")?.name).toBe("Sync Client Edited in Sheet");

    // 4. Manual brand-new row in Google Sheet without ID gets auto-generated unique ID written back
    const createdInSheet = await processSheetWebhookEvent(
      {
        eventId: "evt_new_3",
        spreadsheetId: SPREADSHEET_IDS.clients,
        sheetKey: "clients",
        eventType: "create",
        records: [
          {
            rowNumber: 3,
            data: { name: "Manual Sheet Client", email: "manual@sheet.io", status: "PROSPECT" },
          },
        ],
      },
      { retry },
    );
    expect(createdInSheet.processed).toBe(1);
    expect(createdInSheet.assignedIds).toHaveLength(1);
    const assignedId = createdInSheet.assignedIds[0].id;
    expect(assignedId).toMatch(/^cli_/);
    expect(getMirrorRecord("clients", assignedId)?.name).toBe("Manual Sheet Client");

    // 5. Duplicate eventId is skipped
    const dupEvent = await processSheetWebhookEvent(
      {
        eventId: "evt_new_3",
        spreadsheetId: SPREADSHEET_IDS.clients,
        sheetKey: "clients",
        eventType: "create",
        records: [{ rowNumber: 3, data: { name: "Manual Sheet Client" } }],
      },
      { retry },
    );
    expect(dupEvent.skipped).toBe(1);
    expect(dupEvent.processed).toBe(0);
  });
});

describe("Existing CRM Role Permissions for Google Sheets", () => {
  it("enforces SUPER_ADMIN, ADMIN, and TEAM_MEMBER access rules", () => {
    const superAdmin = makeUser("SUPER_ADMIN");
    const admin = makeUser("ADMIN");
    const member = makeUser("TEAM_MEMBER");

    for (const key of SHEET_KEYS) {
      expect(hasSheetPermission(superAdmin, key, "read")).toBe(true);
      expect(hasSheetPermission(superAdmin, key, "create")).toBe(true);
      expect(hasSheetPermission(superAdmin, key, "update")).toBe(true);
      expect(hasSheetPermission(superAdmin, key, "delete")).toBe(true);
    }

    expect(hasSheetPermission(admin, "clients", "create")).toBe(true);
    expect(hasSheetPermission(admin, "finance", "read")).toBe(true);
    expect(hasSheetPermission(admin, "credentials", "read")).toBe(true);
    expect(hasSheetPermission(admin, "credentials", "create")).toBe(false);
    expect(hasSheetPermission(admin, "company", "update")).toBe(false);

    expect(hasSheetPermission(member, "projects", "read")).toBe(true);
    expect(hasSheetPermission(member, "projects", "create")).toBe(false);
    expect(hasSheetPermission(member, "clients", "read")).toBe(false);
    expect(hasSheetPermission(member, "finance", "read")).toBe(false);
    expect(hasSheetPermission(member, "credentials", "read")).toBe(false);
  });
});
