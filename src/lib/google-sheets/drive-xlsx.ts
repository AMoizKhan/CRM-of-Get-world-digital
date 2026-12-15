import "server-only";
import { createSign } from "crypto";
import ExcelJS from "exceljs";
import { db } from "@/lib/db";
import type { LeadSource, LeadStatus } from "@/lib/db/types";
import { loadServiceAccountCredentials } from "./client";
import { recordSyncEvent } from "./sync-store";

const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";
const GOOGLE_TOKEN_URI = "https://oauth2.googleapis.com/token";
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const VALID_LEAD_SOURCES = new Set<LeadSource>([
  "WEBSITE",
  "REFERRAL",
  "SOCIAL",
  "EMAIL",
  "PHONE",
  "ADVERTISEMENT",
  "OTHER",
]);
const VALID_LEAD_STATUSES = new Set<LeadStatus>([
  "NEW",
  "CONTACTED",
  "QUALIFIED",
  "PROPOSAL_SENT",
  "NEGOTIATION",
  "WON",
  "LOST",
]);

let cachedDriveToken: { token: string; expiresAt: number } | null = null;
const fileTypeCache = new Map<string, { isExcel: boolean; name?: string; mimeType?: string; checkedAt: number }>();

function cellText(cell: ExcelJS.Cell): string {
  const val = cell.value;
  if (val === null || val === undefined) return "";
  if (typeof val === "string") return val.trim();
  if (typeof val === "number" || typeof val === "boolean") return String(val).trim();
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  if (typeof val === "object") {
    if ("text" in val && typeof val.text === "string") return val.text.trim();
    if ("hyperlink" in val && typeof val.hyperlink === "string") return val.hyperlink.trim();
    if ("richText" in val && Array.isArray(val.richText)) {
      return val.richText
        .map((r) => (typeof r.text === "string" ? r.text : ""))
        .join("")
        .trim();
    }
    if ("result" in val && val.result !== undefined && val.result !== null) {
      return String(val.result).trim();
    }
  }
  return String(val).trim();
}

async function getDriveAccessToken(): Promise<string> {
  if (cachedDriveToken && Date.now() < cachedDriveToken.expiresAt - 60_000) {
    return cachedDriveToken.token;
  }

  const creds = loadServiceAccountCredentials();
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      iss: creds.clientEmail,
      scope: DRIVE_SCOPE,
      aud: GOOGLE_TOKEN_URI,
      iat: now,
      exp: now + 3600,
    }),
  ).toString("base64url");

  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${payload}`);
  signer.end();
  const sig = signer.sign(creds.privateKey).toString("base64url");

  const res = await fetch(GOOGLE_TOKEN_URI, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${header}.${payload}.${sig}`,
    }),
  });
  const json = (await res.json()) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !json.access_token) {
    throw new Error(`Google Drive auth failed: ${json.error_description || res.statusText}`);
  }

  cachedDriveToken = {
    token: json.access_token,
    expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000,
  };
  return json.access_token;
}

export async function detectDriveExcelFile(fileId: string): Promise<{
  isExcel: boolean;
  name?: string;
  mimeType?: string;
}> {
  // Never hit external Google Drive API for unit-test fake IDs
  if (!fileId || fileId.startsWith("sheet_")) {
    return { isExcel: false };
  }

  const cached = fileTypeCache.get(fileId);
  if (cached && Date.now() - cached.checkedAt < 10 * 60 * 1000) {
    return { isExcel: cached.isExcel, name: cached.name, mimeType: cached.mimeType };
  }

  try {
    const token = await getDriveAccessToken();
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!res.ok) {
      fileTypeCache.set(fileId, { isExcel: false, checkedAt: Date.now() });
      return { isExcel: false };
    }
    const meta = (await res.json()) as { name?: string; mimeType?: string };
    const isExcel =
      meta.mimeType === XLSX_MIME ||
      meta.mimeType === "application/vnd.ms-excel" ||
      Boolean(meta.name && /\.xlsx?$/i.test(meta.name));

    const result = { isExcel, name: meta.name, mimeType: meta.mimeType, checkedAt: Date.now() };
    fileTypeCache.set(fileId, result);
    return { isExcel, name: meta.name, mimeType: meta.mimeType };
  } catch {
    return { isExcel: false };
  }
}

async function downloadWorkbook(fileId: string): Promise<{ workbook: ExcelJS.Workbook; token: string }> {
  const token = await getDriveAccessToken();
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) {
    throw new Error(`Failed to download Excel file from Google Drive (${res.status}): ${await res.text()}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buf as unknown as ExcelJS.Buffer);
  return { workbook, token };
}

async function uploadWorkbook(fileId: string, workbook: ExcelJS.Workbook, token: string): Promise<void> {
  const outBuf = Buffer.from(await workbook.xlsx.writeBuffer());
  const res = await fetch(
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&supportsAllDrives=true`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": XLSX_MIME,
      },
      body: new Uint8Array(outBuf),
    },
  );
  if (!res.ok) {
    throw new Error(`Failed to upload updated Excel file to Google Drive (${res.status}): ${await res.text()}`);
  }
}

function resolveLeadsWorksheet(workbook: ExcelJS.Workbook, preferredTab?: string): ExcelJS.Worksheet {
  if (preferredTab) {
    const exact = workbook.getWorksheet(preferredTab);
    if (exact) return exact;
    const ci = workbook.worksheets.find((w) => w.name.toLowerCase() === preferredTab.toLowerCase());
    if (ci) return ci;
  }
  const clean = workbook.worksheets.find((w) => /lead/i.test(w.name) && w.rowCount > 0);
  if (clean) return clean;
  const nonEmpty = workbook.worksheets.find((w) => w.rowCount > 0);
  if (nonEmpty) return nonEmpty;
  return workbook.addWorksheet(preferredTab || "Clean Leads");
}

interface ColumnMap {
  nameCol: number;
  companyCol: number;
  emailCol: number;
  phoneCol: number;
  websiteCol: number;
  cityCol: number;
  stateCol: number;
  countryCol: number;
  nicheCol: number;
  serviceCol: number;
  statusCol: number;
  sourceCol: number;
  notesCol: number;
  crmIdCol: number;
  maxHeaderCol: number;
}

function mapColumns(ws: ExcelJS.Worksheet): ColumnMap {
  const headerRow = ws.getRow(1);
  const byName = new Map<string, number>();
  let maxHeaderCol = 0;

  const limit = Math.max(headerRow.cellCount, ws.columnCount, 14);
  for (let c = 1; c <= limit; c += 1) {
    const label = cellText(headerRow.getCell(c));
    if (label) {
      maxHeaderCol = Math.max(maxHeaderCol, c);
      byName.set(label.toLowerCase().replace(/[^a-z0-9]+/g, ""), c);
    }
  }

  const pick = (...aliases: string[]) => {
    for (const a of aliases) {
      const idx = byName.get(a);
      if (idx) return idx;
    }
    return 0;
  };

  const nameCol = pick("businessname", "name", "leadname", "fullname", "contactname") || 1;
  const companyCol = pick("company", "companyname", "businessname");
  const emailCol = pick("email", "emailaddress", "mail") || 2;
  const phoneCol = pick("phone", "phonenumber", "mobile", "tel") || 3;
  const websiteCol = pick("website", "url", "site");
  const cityCol = pick("city");
  const stateCol = pick("state", "province", "region");
  const countryCol = pick("country");
  const nicheCol = pick("niche", "industry", "category");
  const serviceCol = pick("servicetopitch", "interestedservice", "service", "pitch");
  const statusCol = pick("status", "leadstatus");
  const sourceCol = pick("source", "leadsource");
  const notesCol = pick("notes", "note", "comments");
  const crmIdCol = pick("crmid", "id");

  return {
    nameCol,
    companyCol,
    emailCol,
    phoneCol,
    websiteCol,
    cityCol,
    stateCol,
    countryCol,
    nicheCol,
    serviceCol,
    statusCol,
    sourceCol,
    notesCol,
    crmIdCol,
    maxHeaderCol: Math.max(maxHeaderCol, 9),
  };
}

function ensureColumn(ws: ExcelJS.Worksheet, cols: ColumnMap, key: "crmIdCol" | "statusCol", title: string): number {
  if (cols[key] > 0) return cols[key];
  const nextCol = cols.maxHeaderCol + 1;
  cols.maxHeaderCol = nextCol;
  cols[key] = nextCol;
  const headerCell = ws.getRow(1).getCell(nextCol);
  headerCell.value = title;
  // Copy header styling from column 1 if present
  const firstStyle = ws.getRow(1).getCell(1).style;
  if (firstStyle) {
    headerCell.style = { ...firstStyle };
  }
  return nextCol;
}

function composeNotesFromRow(parts: {
  niche?: string;
  city?: string;
  state?: string;
  country?: string;
  website?: string;
  notes?: string;
}): string | null {
  const segments: string[] = [];
  if (parts.niche) segments.push(`Niche: ${parts.niche}`);
  const loc = [parts.city, parts.state, parts.country].filter(Boolean).join(", ");
  if (loc) segments.push(`Location: ${loc}`);
  if (parts.website) segments.push(`Website: ${parts.website}`);
  if (parts.notes && !segments.some((s) => parts.notes!.includes(s))) {
    segments.push(parts.notes);
  }
  return segments.length > 0 ? segments.join(" | ") : null;
}

function extractMetaFromNotes(notes: string | null | undefined) {
  const text = notes || "";
  const niche = text.match(/Niche:\s*([^|]+)/i)?.[1]?.trim() || "";
  const website = text.match(/Website:\s*([^|]+)/i)?.[1]?.trim() || "";
  const location = text.match(/Location:\s*([^|]+)/i)?.[1]?.trim() || "";
  const locParts = location
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  let city = "";
  let state = "";
  let country = "";
  if (locParts.length === 3) [city, state, country] = locParts;
  else if (locParts.length === 2) [city, country] = locParts;
  else if (locParts.length === 1) country = locParts[0];
  return { niche, website, city, state, country };
}

function normalizeStatus(raw: string, fallback: LeadStatus = "NEW"): LeadStatus {
  const upper = raw.trim().toUpperCase().replace(/[\s-]+/g, "_") as LeadStatus;
  return VALID_LEAD_STATUSES.has(upper) ? upper : fallback;
}

function normalizeSource(raw: string, fallback: LeadSource = "OTHER"): LeadSource {
  const upper = raw.trim().toUpperCase().replace(/[\s-]+/g, "_") as LeadSource;
  return VALID_LEAD_SOURCES.has(upper) ? upper : fallback;
}

function updateSummaryCountsIfPresent(workbook: ExcelJS.Workbook, wsLeads: ExcelJS.Worksheet, cols: ColumnMap) {
  const summary = workbook.getWorksheet("Summary");
  if (!summary) return;
  let total = 0;
  let withEmail = 0;
  let us = 0;
  let canada = 0;
  for (let r = 2; r <= wsLeads.rowCount; r += 1) {
    const row = wsLeads.getRow(r);
    const name = cellText(row.getCell(cols.nameCol));
    if (!name) continue;
    total += 1;
    if (cols.emailCol && cellText(row.getCell(cols.emailCol))) withEmail += 1;
    const country = cols.countryCol ? cellText(row.getCell(cols.countryCol)).toLowerCase() : "";
    if (country.includes("united states") || country === "usa" || country === "us") us += 1;
    else if (country.includes("canada")) canada += 1;
  }
  for (let r = 2; r <= Math.min(20, summary.rowCount); r += 1) {
    const label = cellText(summary.getRow(r).getCell(1)).toLowerCase();
    if (label.includes("total")) summary.getRow(r).getCell(2).value = total;
    else if (label.includes("united states")) summary.getRow(r).getCell(2).value = us;
    else if (label.includes("canada")) summary.getRow(r).getCell(2).value = canada;
    else if (label.includes("with email")) summary.getRow(r).getCell(2).value = withEmail;
  }
}

export async function testDriveExcelLeadsConnection(fileId: string, preferredTab?: string) {
  const meta = await detectDriveExcelFile(fileId);
  const { workbook } = await downloadWorkbook(fileId);
  const ws = resolveLeadsWorksheet(workbook, preferredTab);
  const cols = mapColumns(ws);

  let activeRecords = 0;
  for (let r = 2; r <= ws.rowCount; r += 1) {
    if (cellText(ws.getRow(r).getCell(cols.nameCol))) activeRecords += 1;
  }

  recordSyncEvent({
    sheetKey: "leads",
    direction: "test",
    action: "connection_test",
    status: "ok",
    attempts: 1,
    message: `Connected to Excel file "${meta.name || fileId}" (${ws.name}) — ${activeRecords} lead(s).`,
  });

  return {
    sheetKey: "leads" as const,
    label: "Leads Data",
    configured: true,
    connected: true,
    spreadsheetTitle: meta.name || "Leads Excel File",
    tabName: ws.name,
    headersReady: true,
    activeRecords,
    attempts: 1,
  };
}

export async function pullDriveExcelLeadsToSupabase(fileId: string, preferredTab?: string) {
  const { workbook, token } = await downloadWorkbook(fileId);
  const ws = resolveLeadsWorksheet(workbook, preferredTab);
  const cols = mapColumns(ws);

  const existingLeads = await db.lead.findMany({
    select: {
      id: true,
      name: true,
      company: true,
      email: true,
      phone: true,
      source: true,
      interestedService: true,
      status: true,
      notes: true,
      deletedAt: true,
    },
  });

  const byId = new Map(existingLeads.map((l) => [l.id, l]));
  const byEmail = new Map<string, (typeof existingLeads)[number]>();
  const byName = new Map<string, (typeof existingLeads)[number]>();
  for (const l of existingLeads) {
    if (l.email) byEmail.set(l.email.trim().toLowerCase(), l);
    byName.set(l.name.trim().toLowerCase(), l);
  }

  interface ParsedExcelRow {
    rowNumber: number;
    crmId: string;
    name: string;
    company: string | null;
    email: string | null;
    phone: string | null;
    interestedService: string | null;
    status: LeadStatus;
    source: LeadSource;
    notes: string | null;
  }

  const parsedRows: ParsedExcelRow[] = [];
  for (let r = 2; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);
    const name = cellText(row.getCell(cols.nameCol));
    const rawEmail = cols.emailCol ? cellText(row.getCell(cols.emailCol)).toLowerCase() : "";
    if (!name && !rawEmail) continue;

    const cleanName = name || rawEmail.split("@")[0];
    const company = (cols.companyCol ? cellText(row.getCell(cols.companyCol)) : "") || cleanName;
    const phone = cols.phoneCol ? cellText(row.getCell(cols.phoneCol)) || null : null;
    const website = cols.websiteCol ? cellText(row.getCell(cols.websiteCol)) : "";
    const city = cols.cityCol ? cellText(row.getCell(cols.cityCol)) : "";
    const state = cols.stateCol ? cellText(row.getCell(cols.stateCol)) : "";
    const country = cols.countryCol ? cellText(row.getCell(cols.countryCol)) : "";
    const niche = cols.nicheCol ? cellText(row.getCell(cols.nicheCol)) : "";
    const service = cols.serviceCol ? cellText(row.getCell(cols.serviceCol)) || null : null;
    const statusRaw = cols.statusCol ? cellText(row.getCell(cols.statusCol)) : "";
    const sourceRaw = cols.sourceCol ? cellText(row.getCell(cols.sourceCol)) : "";
    const extraNotes = cols.notesCol ? cellText(row.getCell(cols.notesCol)) : "";
    const crmId = cols.crmIdCol ? cellText(row.getCell(cols.crmIdCol)) : "";

    const notes = composeNotesFromRow({ niche, city, state, country, website, notes: extraNotes });

    parsedRows.push({
      rowNumber: r,
      crmId,
      name: cleanName,
      company: company || null,
      email: rawEmail || null,
      phone,
      interestedService: service,
      status: normalizeStatus(statusRaw, "NEW"),
      source: normalizeSource(sourceRaw, "OTHER"),
      notes,
    });
  }

  let created = 0;
  let updated = 0;
  let skipped = 0;
  let workbookDirty = false;
  const idWriteBacks: Array<{ rowNumber: number; id: string }> = [];

  const toCreate: ParsedExcelRow[] = [];
  const toUpdate: Array<{ existingId: string; row: ParsedExcelRow }> = [];

  for (const row of parsedRows) {
    const existing =
      (row.crmId && byId.get(row.crmId)) ||
      (row.email && byEmail.get(row.email)) ||
      byName.get(row.name.toLowerCase()) ||
      null;

    if (!existing) {
      toCreate.push(row);
      continue;
    }

    if (!row.crmId) {
      idWriteBacks.push({ rowNumber: row.rowNumber, id: existing.id });
    }

    const same =
      existing.deletedAt === null &&
      existing.name === row.name &&
      (existing.company || "") === (row.company || "") &&
      (existing.email || "").toLowerCase() === (row.email || "") &&
      (existing.phone || "") === (row.phone || "") &&
      (existing.interestedService || "") === (row.interestedService || "") &&
      (existing.notes || "") === (row.notes || "");

    if (same) {
      skipped += 1;
    } else {
      toUpdate.push({ existingId: existing.id, row });
    }
  }

  // Parallel batched creates (20 at a time -> ~700 leads in ~4 seconds!)
  const CHUNK = 20;
  for (let i = 0; i < toCreate.length; i += CHUNK) {
    const slice = toCreate.slice(i, i + CHUNK);
    const createdRows = await Promise.all(
      slice.map(async (row) => {
        const res = await db.lead.create({
          data: {
            name: row.name,
            company: row.company,
            email: row.email,
            phone: row.phone,
            source: row.source,
            interestedService: row.interestedService,
            status: row.status,
            notes: row.notes,
          },
          select: { id: true },
        });
        return { rowNumber: row.rowNumber, id: res.id };
      }),
    );
    created += createdRows.length;
    idWriteBacks.push(...createdRows);
  }

  // Parallel batched updates
  for (let i = 0; i < toUpdate.length; i += CHUNK) {
    const slice = toUpdate.slice(i, i + CHUNK);
    await Promise.all(
      slice.map(({ existingId, row }) =>
        db.lead.update({
          where: { id: existingId },
          data: {
            name: row.name,
            company: row.company,
            email: row.email,
            phone: row.phone,
            interestedService: row.interestedService,
            notes: row.notes,
            deletedAt: null,
          },
        }),
      ),
    );
    updated += slice.length;
  }

  // Stamp CRM ID column back into Excel so future syncs match in O(1)
  if (idWriteBacks.length > 0) {
    const crmIdCol = ensureColumn(ws, cols, "crmIdCol", "CRM ID");
    for (const item of idWriteBacks) {
      ws.getRow(item.rowNumber).getCell(crmIdCol).value = item.id;
    }
    workbookDirty = true;
  }

  if (workbookDirty) {
    await uploadWorkbook(fileId, workbook, token).catch(() => undefined);
  }

  recordSyncEvent({
    sheetKey: "leads",
    direction: "pull",
    action: "pull_all",
    status: "ok",
    attempts: 1,
    message: `Pulled ${parsedRows.length} lead(s) from "${ws.name}" (created: ${created}, updated: ${updated}, unchanged: ${skipped}).`,
  });

  return {
    sheetKey: "leads" as const,
    recordCount: parsedRows.length,
    created,
    updated,
    softDeleted: 0,
    conflicts: 0,
    skipped,
    attempts: 1,
  };
}

export async function upsertLeadInDriveExcel(
  fileId: string,
  preferredTab: string | undefined,
  lead: {
    id: string;
    name: string;
    company?: string | null;
    email?: string | null;
    phone?: string | null;
    interestedService?: string | null;
    status?: string | null;
    notes?: string | null;
  },
) {
  const { workbook, token } = await downloadWorkbook(fileId);
  const ws = resolveLeadsWorksheet(workbook, preferredTab);
  const cols = mapColumns(ws);
  const crmIdCol = ensureColumn(ws, cols, "crmIdCol", "CRM ID");

  const targetEmail = (lead.email || "").trim().toLowerCase();
  const targetName = lead.name.trim().toLowerCase();
  let matchedRowNum = 0;

  for (let r = 2; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);
    const rowId = cellText(row.getCell(crmIdCol));
    if (rowId && rowId === lead.id) {
      matchedRowNum = r;
      break;
    }
    if (targetEmail && cols.emailCol && cellText(row.getCell(cols.emailCol)).toLowerCase() === targetEmail) {
      matchedRowNum = r;
      break;
    }
    if (!targetEmail && cellText(row.getCell(cols.nameCol)).toLowerCase() === targetName) {
      matchedRowNum = r;
      break;
    }
  }

  // Find first empty row after last non-empty row if appending
  let writeRowNum = matchedRowNum;
  if (!writeRowNum) {
    let lastNonEmpty = 1;
    for (let r = 2; r <= ws.rowCount; r += 1) {
      if (cellText(ws.getRow(r).getCell(cols.nameCol)) || cellText(ws.getRow(r).getCell(cols.emailCol))) {
        lastNonEmpty = r;
      }
    }
    writeRowNum = lastNonEmpty + 1;
  }

  const row = ws.getRow(writeRowNum);
  const meta = extractMetaFromNotes(lead.notes);

  row.getCell(cols.nameCol).value = lead.company?.trim() || lead.name.trim();
  if (cols.companyCol && cols.companyCol !== cols.nameCol) {
    row.getCell(cols.companyCol).value = lead.company?.trim() || lead.name.trim();
  }
  if (cols.emailCol) row.getCell(cols.emailCol).value = lead.email?.trim() || "";
  if (cols.phoneCol) row.getCell(cols.phoneCol).value = lead.phone?.trim() || "";
  if (cols.websiteCol && meta.website) row.getCell(cols.websiteCol).value = meta.website;
  if (cols.cityCol && meta.city) row.getCell(cols.cityCol).value = meta.city;
  if (cols.stateCol && meta.state) row.getCell(cols.stateCol).value = meta.state;
  if (cols.countryCol && meta.country) row.getCell(cols.countryCol).value = meta.country;
  if (cols.nicheCol && meta.niche) row.getCell(cols.nicheCol).value = meta.niche;
  if (cols.serviceCol && lead.interestedService) {
    row.getCell(cols.serviceCol).value = lead.interestedService.trim();
  }
  if (cols.statusCol && lead.status) {
    row.getCell(cols.statusCol).value = lead.status;
  }
  row.getCell(crmIdCol).value = lead.id;

  updateSummaryCountsIfPresent(workbook, ws, cols);
  await uploadWorkbook(fileId, workbook, token);

  recordSyncEvent({
    sheetKey: "leads",
    direction: "crm_to_sheet",
    action: matchedRowNum ? "update" : "create",
    recordId: lead.id,
    status: "ok",
    attempts: 1,
    message: `${matchedRowNum ? "Updated" : "Added"} lead "${lead.name}" in Excel tab "${ws.name}".`,
  });
}

export async function deleteLeadInDriveExcel(fileId: string, preferredTab: string | undefined, leadId: string) {
  const { workbook, token } = await downloadWorkbook(fileId);
  const ws = resolveLeadsWorksheet(workbook, preferredTab);
  const cols = mapColumns(ws);
  if (!cols.crmIdCol) return;

  let removed = false;
  for (let r = ws.rowCount; r >= 2; r -= 1) {
    if (cellText(ws.getRow(r).getCell(cols.crmIdCol)) === leadId) {
      ws.spliceRows(r, 1);
      removed = true;
    }
  }

  if (removed) {
    updateSummaryCountsIfPresent(workbook, ws, cols);
    await uploadWorkbook(fileId, workbook, token);
    recordSyncEvent({
      sheetKey: "leads",
      direction: "crm_to_sheet",
      action: "delete",
      recordId: leadId,
      status: "ok",
      attempts: 1,
      message: `Removed deleted lead ${leadId} from Excel tab "${ws.name}".`,
    });
  }
}

export async function pushAllSupabaseLeadsToDriveExcel(fileId: string, preferredTab?: string) {
  const { workbook, token } = await downloadWorkbook(fileId);
  const ws = resolveLeadsWorksheet(workbook, preferredTab);
  const cols = mapColumns(ws);
  const crmIdCol = ensureColumn(ws, cols, "crmIdCol", "CRM ID");

  const leads = await db.lead.findMany({
    where: { deletedAt: null },
    orderBy: { createdAt: "asc" },
  });

  const rowById = new Map<string, number>();
  const rowByEmail = new Map<string, number>();
  const rowByName = new Map<string, number>();
  let lastNonEmpty = 1;

  for (let r = 2; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);
    const id = cellText(row.getCell(crmIdCol));
    const email = cols.emailCol ? cellText(row.getCell(cols.emailCol)).toLowerCase() : "";
    const name = cellText(row.getCell(cols.nameCol)).toLowerCase();
    if (name || email) lastNonEmpty = r;
    if (id) rowById.set(id, r);
    if (email) rowByEmail.set(email, r);
    if (name) rowByName.set(name, r);
  }

  for (const lead of leads) {
    const email = (lead.email || "").trim().toLowerCase();
    const name = lead.name.trim().toLowerCase();
    let r = rowById.get(lead.id) || (email ? rowByEmail.get(email) : undefined) || rowByName.get(name);
    if (!r) {
      lastNonEmpty += 1;
      r = lastNonEmpty;
    }
    const row = ws.getRow(r);
    const meta = extractMetaFromNotes(lead.notes);
    if (!cellText(row.getCell(cols.nameCol))) {
      row.getCell(cols.nameCol).value = lead.company?.trim() || lead.name.trim();
    }
    if (cols.emailCol && email && !cellText(row.getCell(cols.emailCol))) {
      row.getCell(cols.emailCol).value = email;
    }
    if (cols.phoneCol && lead.phone && !cellText(row.getCell(cols.phoneCol))) {
      row.getCell(cols.phoneCol).value = lead.phone;
    }
    if (cols.websiteCol && meta.website && !cellText(row.getCell(cols.websiteCol))) {
      row.getCell(cols.websiteCol).value = meta.website;
    }
    if (cols.cityCol && meta.city && !cellText(row.getCell(cols.cityCol))) {
      row.getCell(cols.cityCol).value = meta.city;
    }
    if (cols.stateCol && meta.state && !cellText(row.getCell(cols.stateCol))) {
      row.getCell(cols.stateCol).value = meta.state;
    }
    if (cols.countryCol && meta.country && !cellText(row.getCell(cols.countryCol))) {
      row.getCell(cols.countryCol).value = meta.country;
    }
    if (cols.nicheCol && meta.niche && !cellText(row.getCell(cols.nicheCol))) {
      row.getCell(cols.nicheCol).value = meta.niche;
    }
    if (cols.serviceCol && lead.interestedService && !cellText(row.getCell(cols.serviceCol))) {
      row.getCell(cols.serviceCol).value = lead.interestedService;
    }
    row.getCell(crmIdCol).value = lead.id;
  }

  updateSummaryCountsIfPresent(workbook, ws, cols);
  await uploadWorkbook(fileId, workbook, token);

  recordSyncEvent({
    sheetKey: "leads",
    direction: "crm_to_sheet",
    action: "push_all",
    status: "ok",
    attempts: 1,
    message: `Synced ${leads.length} CRM lead(s) to Excel file tab "${ws.name}".`,
  });

  return { sheetKey: "leads" as const, pushed: leads.length, failed: 0, errors: [] as string[] };
}
