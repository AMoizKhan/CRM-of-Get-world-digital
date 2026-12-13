import ExcelJS from "exceljs";

export const IMPORT_MODULES = [
  "clients",
  "leads",
  "projects",
  "tasks",
  "tickets",
  "invoices",
  "payments",
  "expenses",
  "calendar",
] as const;

export type ImportModule = (typeof IMPORT_MODULES)[number];

export function isImportModule(value: string): value is ImportModule {
  return (IMPORT_MODULES as readonly string[]).includes(value);
}

export type RawImportRow = Record<string, unknown>;

export const MODULE_TEMPLATES: Record<
  ImportModule,
  { label: string; columns: string[]; sample: Record<string, string> }
> = {
  clients: {
    label: "Clients",
    columns: ["name", "companyName", "email", "phone", "website", "city", "country", "address", "type", "status", "notes"],
    sample: {
      name: "Ayesha Malik",
      companyName: "Crescent Digital",
      email: "ayesha@crescentdigital.example",
      phone: "+1 555-0140",
      website: "https://crescentdigital.example",
      city: "Dubai",
      country: "UAE",
      address: "Business Bay",
      type: "COMPANY",
      status: "ACTIVE",
      notes: "Imported client record",
    },
  },
  leads: {
    label: "Leads",
    columns: ["name", "company", "email", "phone", "source", "estimatedBudget", "interestedService", "nextFollowUp", "status", "notes"],
    sample: {
      name: "Bilal Ahmed",
      company: "Vertex Retail",
      email: "bilal@vertexretail.example",
      phone: "+92 300-0102030",
      source: "WEBSITE",
      estimatedBudget: "4500",
      interestedService: "CRM & Web Portal",
      nextFollowUp: "2026-12-20",
      status: "NEW",
      notes: "Requested demo call",
    },
  },
  projects: {
    label: "Projects",
    columns: ["name", "code", "clientName", "description", "startDate", "deadline", "estimatedBudget", "finalAmount", "priority", "status"],
    sample: {
      name: "Corporate Website Redesign",
      code: "",
      clientName: "Ayesha Malik",
      description: "Full website redesign with SEO optimization",
      startDate: "2026-12-15",
      deadline: "2027-02-01",
      estimatedBudget: "6000",
      finalAmount: "6000",
      priority: "HIGH",
      status: "PLANNING",
    },
  },
  tasks: {
    label: "Tasks",
    columns: ["title", "description", "projectCode", "assigneeEmail", "deadline", "priority", "status"],
    sample: {
      title: "Design homepage wireframes",
      description: "Prepare desktop and mobile wireframes for client sign-off",
      projectCode: "",
      assigneeEmail: "owner@getworld.digital",
      deadline: "2026-12-25",
      priority: "MEDIUM",
      status: "TODO",
    },
  },
  tickets: {
    label: "Tickets",
    columns: ["subject", "description", "clientName", "projectCode", "assigneeEmail", "dueDate", "priority", "status"],
    sample: {
      subject: "SSL certificate renewal check",
      description: "Verify automated TLS certificate renewal on staging domain",
      clientName: "",
      projectCode: "",
      assigneeEmail: "owner@getworld.digital",
      dueDate: "2026-12-22",
      priority: "HIGH",
      status: "OPEN",
    },
  },
  invoices: {
    label: "Invoices",
    columns: ["clientName", "projectCode", "issueDate", "dueDate", "itemDescription", "quantity", "unitPrice", "discount", "taxRate", "status", "notes"],
    sample: {
      clientName: "Ayesha Malik",
      projectCode: "",
      issueDate: "2026-12-13",
      dueDate: "2026-12-27",
      itemDescription: "Website Discovery & UI Design",
      quantity: "1",
      unitPrice: "2500",
      discount: "0",
      taxRate: "0",
      status: "DRAFT",
      notes: "Net 14 payment terms",
    },
  },
  payments: {
    label: "Payments",
    columns: ["clientName", "invoiceNumber", "amount", "method", "status", "paidAt", "notes"],
    sample: {
      clientName: "Ayesha Malik",
      invoiceNumber: "",
      amount: "1250",
      method: "BANK_TRANSFER",
      status: "COMPLETED",
      paidAt: "2026-12-13",
      notes: "50% upfront payment",
    },
  },
  expenses: {
    label: "Expenses",
    columns: ["title", "category", "amount", "date", "method", "description"],
    sample: {
      title: "Cloud Hosting Subscription",
      category: "HOSTING",
      amount: "149.00",
      date: "2026-12-13",
      method: "CARD",
      description: "Monthly production cloud infrastructure",
    },
  },
  calendar: {
    label: "Calendar Events",
    columns: ["title", "description", "startAt", "endAt", "type", "clientName"],
    sample: {
      title: "Client Kickoff Meeting",
      description: "Review project milestones and deliverables",
      startAt: "2026-12-18T10:00",
      endAt: "2026-12-18T11:00",
      type: "MEETING",
      clientName: "",
    },
  },
};

const PLACEHOLDER_VALUES = new Set(["-", "--", "—", "–", "n/a", "na", "none", "null", "nil", "undefined"]);

export function isPlaceholder(value: string): boolean {
  return PLACEHOLDER_VALUES.has(value.trim().toLowerCase());
}

export function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function pickField(row: RawImportRow, aliases: string[]): string {
  const index = new Map<string, unknown>();
  for (const [k, v] of Object.entries(row)) {
    index.set(normalizeKey(k), v);
  }
  for (const alias of aliases) {
    const val = index.get(normalizeKey(alias));
    if (val !== undefined && val !== null) {
      const str = String(val).trim();
      if (str !== "" && !isPlaceholder(str)) {
        return str;
      }
    }
  }
  return "";
}

export function cleanEmail(raw: string): string {
  const cleaned = raw.trim().replace(/^mailto:/i, "").trim();
  if (!cleaned || isPlaceholder(cleaned)) return "";
  return cleaned;
}

export function cleanMoneyValue(raw: string, fallback = ""): string {
  const trimmed = raw.trim();
  if (!trimmed || isPlaceholder(trimmed)) return fallback;
  const normalized = trimmed.replace(/,/g, "").replace(/[^0-9.-]/g, "");
  if (!normalized) return fallback;
  const num = Number(normalized);
  if (!Number.isFinite(num)) return fallback;
  const abs = Math.abs(num);
  return Number.isInteger(abs) ? String(abs) : abs.toFixed(2).replace(/\.?0+$/, "");
}

function excelSerialToIsoDate(serial: number): string {
  // Excel epoch starts 1899-12-30 (accounts for 1900 leap-year bug)
  const utcMs = Math.round((serial - 25569) * 86400 * 1000);
  const d = new Date(utcMs);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

export function normalizeDate(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || isPlaceholder(trimmed)) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  if (/^\d{4}\/\d{1,2}\/\d{1,2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split("/");
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  // Handle DD/MM/YYYY or MM/DD/YYYY (prefer DD/MM/YYYY when first part > 12)
  const slashMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (slashMatch) {
    const a = Number(slashMatch[1]);
    const b = Number(slashMatch[2]);
    const y = slashMatch[3];
    const [month, day] = a > 12 ? [b, a] : b > 12 ? [a, b] : [a, b];
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  // Handle Excel serial date numbers (e.g. 46000)
  if (/^\d{5}(\.\d+)?$/.test(trimmed)) {
    const serial = Number(trimmed);
    if (serial >= 20000 && serial <= 80000) {
      return excelSerialToIsoDate(serial);
    }
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return "";
}

export function normalizeDateTime(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || isPlaceholder(trimmed)) return "";
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed)) return trimmed.slice(0, 16);
  const dateOnly = normalizeDate(trimmed);
  if (dateOnly && trimmed.length <= 12) return `${dateOnly}T09:00`;
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 16);
  }
  return dateOnly ? `${dateOnly}T09:00` : "";
}

export function normalizeEnum<T extends string>(
  raw: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const cleaned = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if ((allowed as readonly string[]).includes(cleaned)) {
    return cleaned as T;
  }
  return fallback;
}

export function parseCsvText(text: string): RawImportRow[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  const clean = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch === "\r") {
      continue;
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }

  const nonEmpty = rows.filter((r) => r.some((v) => v.length > 0));
  if (nonEmpty.length < 2) return [];

  const headerIdx = detectHeaderRowIndex(nonEmpty);
  const headers = nonEmpty[headerIdx];
  const result: RawImportRow[] = [];
  for (let i = headerIdx + 1; i < nonEmpty.length; i += 1) {
    const obj: RawImportRow = {};
    let hasValue = false;
    for (let c = 0; c < headers.length; c += 1) {
      const h = headers[c];
      if (!h) continue;
      const val = nonEmpty[i][c] ?? "";
      if (val) hasValue = true;
      obj[h] = val;
    }
    if (hasValue) result.push(obj);
  }
  return result;
}

const KNOWN_HEADER_HINTS = new Set([
  "name",
  "fullname",
  "firstname",
  "lastname",
  "clientname",
  "company",
  "companyname",
  "email",
  "phone",
  "status",
  "title",
  "subject",
  "amount",
  "budget",
  "category",
  "date",
  "deadline",
  "duedate",
  "issuedate",
  "source",
  "priority",
  "projectname",
  "startat",
]);

function detectHeaderRowIndex(rows: string[][]): number {
  const maxCheck = Math.min(rows.length - 1, 6);
  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < maxCheck; i += 1) {
    const cells = rows[i].map((c) => c.trim()).filter(Boolean);
    if (cells.length === 0) continue;
    let hintMatches = 0;
    for (const c of cells) {
      if (KNOWN_HEADER_HINTS.has(normalizeKey(c))) hintMatches += 1;
    }
    const score = hintMatches * 10 + cells.length;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function cellToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text).join("").trim();
    }
    if ("text" in value && value.text !== undefined) {
      return cellToString(value.text as ExcelJS.CellValue).replace(/^mailto:/i, "").trim();
    }
    if ("result" in value && value.result !== undefined) {
      return cellToString(value.result as ExcelJS.CellValue);
    }
    if ("hyperlink" in value && typeof value.hyperlink === "string") {
      return value.hyperlink.replace(/^mailto:/i, "").trim();
    }
  }
  return String(value).trim();
}

export async function parseXlsxBuffer(buffer: Buffer): Promise<RawImportRow[]> {
  const workbook = new ExcelJS.Workbook();
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  await workbook.xlsx.load(arrayBuffer);

  const sheet = workbook.worksheets.find((ws) => ws.rowCount > 0);
  if (!sheet) return [];

  const matrix: string[][] = [];
  for (let r = 1; r <= sheet.rowCount; r += 1) {
    const excelRow = sheet.getRow(r);
    const colCount = Math.max(excelRow.cellCount, sheet.columnCount);
    const arr: string[] = [];
    let hasValue = false;
    for (let c = 1; c <= colCount; c += 1) {
      const val = cellToString(excelRow.getCell(c).value);
      if (val) hasValue = true;
      arr.push(val);
    }
    if (hasValue) matrix.push(arr);
  }

  if (matrix.length < 2) return [];
  const headerIdx = detectHeaderRowIndex(matrix);
  const headers = matrix[headerIdx];

  const rows: RawImportRow[] = [];
  for (let i = headerIdx + 1; i < matrix.length; i += 1) {
    const obj: RawImportRow = {};
    let hasValue = false;
    for (let c = 0; c < headers.length; c += 1) {
      const h = headers[c];
      if (!h) continue;
      const val = matrix[i][c] ?? "";
      if (val) hasValue = true;
      obj[h] = val;
    }
    if (hasValue) rows.push(obj);
  }
  return rows;
}

export function parseJsonBuffer(buffer: Buffer): RawImportRow[] {
  const parsed: unknown = JSON.parse(buffer.toString("utf8").replace(/^\uFEFF/, ""));
  if (Array.isArray(parsed)) {
    return parsed.filter((item): item is RawImportRow => Boolean(item) && typeof item === "object" && !Array.isArray(item));
  }
  if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    const list = obj.data ?? obj.records ?? obj.items ?? obj.rows;
    if (Array.isArray(list)) {
      return list.filter((item): item is RawImportRow => Boolean(item) && typeof item === "object" && !Array.isArray(item));
    }
    return [obj];
  }
  throw new Error("JSON file must contain an array of objects or an object.");
}

export async function parseImportFile(fileName: string, buffer: Buffer): Promise<RawImportRow[]> {
  const ext = fileName.split(".").pop()?.toLowerCase() || "";
  if (ext === "json") return parseJsonBuffer(buffer);
  if (ext === "csv") return parseCsvText(buffer.toString("utf8"));
  if (ext === "xlsx") return parseXlsxBuffer(buffer);
  if (ext === "xls") {
    throw new Error('Legacy ".xls" format is not supported. Save the spreadsheet as ".xlsx" (Excel Workbook) or ".csv" in Excel and upload again.');
  }
  throw new Error("Unsupported file format. Upload a .json, .xlsx (Excel), or .csv file.");
}

export async function buildSampleExcelBuffer(mod: ImportModule): Promise<Buffer> {
  const tpl = MODULE_TEMPLATES[mod];
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(tpl.label);
  sheet.addRow(tpl.columns);
  sheet.addRow(tpl.columns.map((col) => tpl.sample[col] ?? ""));
  sheet.getRow(1).font = { bold: true };
  const out = await workbook.xlsx.writeBuffer();
  return Buffer.from(out);
}
