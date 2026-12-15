import "server-only";
import { z } from "zod";
import { can, canAny } from "@/lib/permissions/access";
import type { CurrentUser } from "@/types/auth";

export const SHEET_KEYS = ["company", "clients", "leads", "users", "credentials", "projects", "finance", "outreach"] as const;
export type SheetKey = (typeof SHEET_KEYS)[number];

export type SheetAction = "read" | "create" | "update" | "delete";

export interface SheetDefinition {
  key: SheetKey;
  label: string;
  envIdVar: string;
  envTabVar: string;
  defaultTab: string;
  idPrefix: string;
  columns: readonly string[];
  searchableFields: readonly string[];
  revalidatePaths: readonly string[];
}

export const SHEET_DEFINITIONS: Record<SheetKey, SheetDefinition> = {
  company: {
    key: "company",
    label: "Company Data",
    envIdVar: "GOOGLE_SHEET_COMPANY_ID",
    envTabVar: "GOOGLE_SHEET_COMPANY_TAB",
    defaultTab: "Company",
    idPrefix: "cmp",
    columns: [
      "id",
      "companyName",
      "website",
      "email",
      "phone",
      "address",
      "invoicePrefix",
      "currency",
      "timezone",
      "taxRate",
      "invoiceNotes",
      "status",
      "version",
      "createdAt",
      "updatedAt",
      "deletedAt",
      "syncSource",
      "lastSyncedAt",
    ],
    searchableFields: ["id", "companyName", "email", "website", "phone", "address"],
    revalidatePaths: ["/dashboard/settings", "/dashboard"],
  },
  clients: {
    key: "clients",
    label: "Clients Data",
    envIdVar: "GOOGLE_SHEET_CLIENTS_ID",
    envTabVar: "GOOGLE_SHEET_CLIENTS_TAB",
    defaultTab: "Clients",
    idPrefix: "cli",
    columns: [
      "id",
      "name",
      "companyName",
      "email",
      "phone",
      "altPhone",
      "website",
      "country",
      "city",
      "address",
      "type",
      "status",
      "managerName",
      "notes",
      "version",
      "createdAt",
      "updatedAt",
      "deletedAt",
      "syncSource",
      "lastSyncedAt",
    ],
    searchableFields: ["id", "name", "companyName", "email", "phone", "city", "country", "notes"],
    revalidatePaths: ["/dashboard/clients", "/dashboard"],
  },
  leads: {
    key: "leads",
    label: "Leads Data",
    envIdVar: "GOOGLE_SHEET_LEADS_ID",
    envTabVar: "GOOGLE_SHEET_LEADS_TAB",
    defaultTab: "Leads",
    idPrefix: "led",
    columns: [
      "id",
      "name",
      "company",
      "email",
      "phone",
      "source",
      "estimatedBudget",
      "interestedService",
      "assignedTo",
      "nextFollowUp",
      "status",
      "notes",
      "convertedAt",
      "version",
      "createdAt",
      "updatedAt",
      "deletedAt",
      "syncSource",
      "lastSyncedAt",
    ],
    searchableFields: ["id", "name", "company", "email", "phone", "source", "interestedService", "status", "notes"],
    revalidatePaths: ["/dashboard/leads", "/dashboard"],
  },
  users: {
    key: "users",
    label: "Admin & CRM Users",
    envIdVar: "GOOGLE_SHEET_USERS_ID",
    envTabVar: "GOOGLE_SHEET_USERS_TAB",
    defaultTab: "Admin & Users",
    idPrefix: "usr",
    columns: [
      "id",
      "name",
      "email",
      "password",
      "phone",
      "role",
      "designation",
      "department",
      "status",
      "allowedModules",
      "joiningDate",
      "lastLoginAt",
      "version",
      "createdAt",
      "updatedAt",
      "deletedAt",
      "syncSource",
      "lastSyncedAt",
    ],
    searchableFields: ["id", "name", "email", "phone", "role", "designation", "department", "status"],
    revalidatePaths: ["/dashboard/users", "/dashboard/team", "/dashboard"],
  },
  credentials: {
    key: "credentials",
    label: "Credentials Data",
    envIdVar: "GOOGLE_SHEET_CREDENTIALS_ID",
    envTabVar: "GOOGLE_SHEET_CREDENTIALS_TAB",
    defaultTab: "Credentials",
    idPrefix: "crd",
    columns: [
      "id",
      "clientId",
      "projectId",
      "serviceName",
      "environment",
      "loginUrl",
      "username",
      "secretRef",
      "vaultProvider",
      "rotationStatus",
      "lastRotatedAt",
      "notes",
      "status",
      "version",
      "createdAt",
      "updatedAt",
      "deletedAt",
      "syncSource",
      "lastSyncedAt",
    ],
    searchableFields: ["id", "clientId", "projectId", "serviceName", "environment", "username", "vaultProvider", "notes"],
    revalidatePaths: ["/dashboard/settings", "/dashboard/clients", "/dashboard/projects"],
  },
  projects: {
    key: "projects",
    label: "Projects Data",
    envIdVar: "GOOGLE_SHEET_PROJECTS_ID",
    envTabVar: "GOOGLE_SHEET_PROJECTS_TAB",
    defaultTab: "Projects",
    idPrefix: "prj",
    columns: [
      "id",
      "code",
      "name",
      "clientId",
      "clientName",
      "description",
      "startDate",
      "deadline",
      "estimatedBudget",
      "finalAmount",
      "managerName",
      "priority",
      "status",
      "version",
      "createdAt",
      "updatedAt",
      "deletedAt",
      "syncSource",
      "lastSyncedAt",
    ],
    searchableFields: ["id", "code", "name", "clientId", "clientName", "managerName", "description"],
    revalidatePaths: ["/dashboard/projects", "/dashboard"],
  },
  finance: {
    key: "finance",
    label: "Finance Data",
    envIdVar: "GOOGLE_SHEET_FINANCE_ID",
    envTabVar: "GOOGLE_SHEET_FINANCE_TAB",
    defaultTab: "Finance",
    idPrefix: "fin",
    columns: [
      "id",
      "recordType",
      "reference",
      "clientId",
      "clientName",
      "projectId",
      "title",
      "category",
      "method",
      "currency",
      "amount",
      "amountPaid",
      "balanceDue",
      "issueDate",
      "dueDate",
      "paidAt",
      "status",
      "notes",
      "version",
      "createdAt",
      "updatedAt",
      "deletedAt",
      "syncSource",
      "lastSyncedAt",
    ],
    searchableFields: ["id", "recordType", "reference", "clientId", "clientName", "title", "category", "notes"],
    revalidatePaths: [
      "/dashboard",
      "/dashboard/invoices",
      "/dashboard/payments",
      "/dashboard/expenses",
      "/dashboard/reports",
    ],
  },
  outreach: {
    key: "outreach",
    label: "Email Outreach",
    envIdVar: "GOOGLE_SHEET_OUTREACH_ID",
    envTabVar: "GOOGLE_SHEET_OUTREACH_TAB",
    defaultTab: "Outreach",
    idPrefix: "out",
    columns: [
      "id",
      "clientId",
      "clientName",
      "clientEmail",
      "companyName",
      "eligible",
      "optedOut",
      "replied",
      "dailyStatus",
      "dailySentAt",
      "followUpDueAt",
      "followUpStatus",
      "followUpSentAt",
      "lastError",
      "notes",
      "status",
      "version",
      "createdAt",
      "updatedAt",
      "deletedAt",
      "syncSource",
      "lastSyncedAt",
    ],
    searchableFields: ["id", "clientId", "clientName", "clientEmail", "companyName", "dailyStatus", "followUpStatus", "notes"],
    revalidatePaths: ["/dashboard/outreach", "/dashboard"],
  },
};

export function isSheetKey(value: string): value is SheetKey {
  return (SHEET_KEYS as readonly string[]).includes(value);
}

export function getSpreadsheetId(key: SheetKey): string | null {
  const def = SHEET_DEFINITIONS[key];
  const fallbackVar = key === "users" ? process.env.GOOGLE_SHEET_CREDENTIALS_ID?.trim() : undefined;
  const raw = process.env[def.envIdVar]?.trim() || fallbackVar || process.env.GOOGLE_SPREADSHEET_ID?.trim();
  return raw || null;
}

export function getSheetTabName(key: SheetKey): string {
  const def = SHEET_DEFINITIONS[key];
  const raw = process.env[def.envTabVar]?.trim();
  return raw || def.defaultTab;
}

export function resolveSheetKeyBySpreadsheetId(spreadsheetId: string, tabName?: string): SheetKey | null {
  const target = spreadsheetId.trim();
  if (!target) return null;
  const matches = SHEET_KEYS.filter((key) => getSpreadsheetId(key) === target);
  if (matches.length === 1) return matches[0];
  if (matches.length > 1 && tabName?.trim()) {
    const normalizedTab = tabName.trim().toLowerCase();
    const byTab = matches.find(
      (key) =>
        getSheetTabName(key).toLowerCase() === normalizedTab ||
        SHEET_DEFINITIONS[key].defaultTab.toLowerCase() === normalizedTab ||
        key === normalizedTab,
    );
    if (byTab) return byTab;
  }
  return null;
}

export function hasServiceAccountConfig(): boolean {
  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim() || process.env.GOOGLE_SERVICE_ACCOUNT_JSON_BASE64?.trim()) {
    return true;
  }
  return Boolean(
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() &&
      process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.trim(),
  );
}

export function isSheetConfigured(key: SheetKey): boolean {
  return hasServiceAccountConfig() && Boolean(getSpreadsheetId(key));
}

export function hasSheetPermission(user: CurrentUser, key: SheetKey, action: SheetAction): boolean {
  switch (key) {
    case "company":
      return action === "read" ? can(user, "settings.read") : can(user, "settings.manage");
    case "clients":
      return can(user, `clients.${action}`);
    case "leads":
      return can(user, `leads.${action}`);
    case "users":
      return can(user, `users.${action}`);
    case "credentials":
      return action === "read"
        ? canAny(user, ["settings.read", "settings.manage"]) && user.role !== "TEAM_MEMBER"
        : can(user, "settings.manage");
    case "projects":
      if (action === "read") return canAny(user, ["projects.read", "projects.read.assigned"]);
      return can(user, `projects.${action}`);
    case "finance":
      if (action === "read") {
        return canAny(user, ["invoices.read", "payments.read", "expenses.read", "reports.financial"]);
      }
      if (action === "create") {
        return canAny(user, ["invoices.create", "payments.create", "expenses.create"]);
      }
      if (action === "update") {
        return canAny(user, ["invoices.update", "payments.update", "expenses.update"]);
      }
      return canAny(user, ["expenses.delete", "invoices.update"]);
    case "outreach":
      return action === "read"
        ? canAny(user, ["outreach.read", "outreach.manage"])
        : can(user, "outreach.manage");
  }
}

// Security enforcement for Credentials Data spreadsheet (Requirement #9):
// Never store raw passwords, API keys, private keys, or bearer tokens in Google Sheets.
const FORBIDDEN_CREDENTIAL_FIELDS = new Set([
  "password",
  "passwd",
  "passphrase",
  "secret",
  "clientsecret",
  "apikey",
  "api_key",
  "token",
  "accesstoken",
  "access_token",
  "refreshtoken",
  "refresh_token",
  "privatekey",
  "private_key",
]);

const ALLOWED_SECRET_REF_PATTERN =
  /^(vault|gcp-sm|aws-sm|azure-kv|1password|bitwarden|doppler|env|kms|ref):\/\/[A-Za-z0-9._:/-]+$|^ref:[A-Za-z0-9._:/-]+$/;

const RAW_SECRET_VALUE_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/i,
  /\bsk-(?:live|test|proj-)?[A-Za-z0-9_-]{16,}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
];

export function assertSafeCredentialPayload(data: Record<string, unknown>) {
  for (const key of Object.keys(data)) {
    if (FORBIDDEN_CREDENTIAL_FIELDS.has(key.toLowerCase())) {
      throw new Error(
        `Field "${key}" is not allowed in Credentials Data. Store a secret reference in "secretRef" (for example: vault://... or gcp-sm://...) instead of raw credentials.`,
      );
    }
  }

  const secretRef = typeof data.secretRef === "string" ? data.secretRef.trim() : "";
  if (secretRef && !ALLOWED_SECRET_REF_PATTERN.test(secretRef)) {
    throw new Error(
      'Invalid "secretRef". Use a secret manager reference URI (e.g. vault://prod/service, gcp-sm://project/secret, aws-sm://secret-id, 1password://vault/item, env://VAR_NAME, or ref:key-id) instead of raw secrets.',
    );
  }

  for (const [field, value] of Object.entries(data)) {
    if (typeof value !== "string" || !value.trim()) continue;
    for (const pattern of RAW_SECRET_VALUE_PATTERNS) {
      if (pattern.test(value)) {
        throw new Error(
          `Raw secret material detected in "${field}". Remove the actual key/token/password and store only a secret reference in "secretRef".`,
        );
      }
    }
  }
}

const optionalText = (max = 2000) => z.string().trim().max(max).optional().default("");

export const companySheetSchema = z.object({
  id: z.string().trim().max(120).optional(),
  companyName: z.string().trim().min(1, "Company name is required.").max(180),
  website: optionalText(300),
  email: optionalText(200),
  phone: optionalText(60),
  address: optionalText(500),
  invoicePrefix: optionalText(20),
  currency: optionalText(10),
  timezone: optionalText(80),
  taxRate: optionalText(20),
  invoiceNotes: optionalText(2000),
  status: optionalText(40),
});

export const clientSheetSchema = z.object({
  id: z.string().trim().max(120).optional(),
  name: z.string().trim().min(1, "Client name is required.").max(180),
  companyName: optionalText(180),
  email: optionalText(200),
  phone: optionalText(60),
  altPhone: optionalText(60),
  website: optionalText(300),
  country: optionalText(100),
  city: optionalText(100),
  address: optionalText(500),
  type: optionalText(40),
  status: optionalText(40),
  managerName: optionalText(160),
  notes: optionalText(5000),
});

export const credentialSheetSchema = z.object({
  id: z.string().trim().max(120).optional(),
  clientId: optionalText(120),
  projectId: optionalText(120),
  serviceName: z.string().trim().min(1, "Service name is required.").max(180),
  environment: optionalText(60),
  loginUrl: optionalText(400),
  username: optionalText(200),
  secretRef: z.string().trim().min(1, "A secure secret reference (secretRef) is required.").max(400),
  vaultProvider: optionalText(100),
  rotationStatus: optionalText(60),
  lastRotatedAt: optionalText(60),
  notes: optionalText(2000),
  status: optionalText(40),
});

export const projectSheetSchema = z.object({
  id: z.string().trim().max(120).optional(),
  code: optionalText(60),
  name: z.string().trim().min(1, "Project name is required.").max(200),
  clientId: optionalText(120),
  clientName: optionalText(180),
  description: optionalText(8000),
  startDate: optionalText(40),
  deadline: optionalText(40),
  estimatedBudget: optionalText(40),
  finalAmount: optionalText(40),
  managerName: optionalText(160),
  priority: optionalText(40),
  status: optionalText(40),
});

export const financeSheetSchema = z.object({
  id: z.string().trim().max(120).optional(),
  recordType: z.enum(["INVOICE", "PAYMENT", "EXPENSE"]).default("INVOICE"),
  reference: optionalText(120),
  clientId: optionalText(120),
  clientName: optionalText(180),
  projectId: optionalText(120),
  title: optionalText(200),
  category: optionalText(80),
  method: optionalText(60),
  currency: optionalText(10),
  amount: optionalText(40),
  amountPaid: optionalText(40),
  balanceDue: optionalText(40),
  issueDate: optionalText(40),
  dueDate: optionalText(40),
  paidAt: optionalText(40),
  status: optionalText(40),
  notes: optionalText(4000),
});

export const leadSheetSchema = z.object({
  id: z.string().trim().max(120).optional(),
  name: z.string().trim().min(1, "Lead name is required.").max(180),
  company: optionalText(180),
  email: optionalText(200),
  phone: optionalText(60),
  source: optionalText(40),
  estimatedBudget: optionalText(40),
  interestedService: optionalText(200),
  assignedTo: optionalText(160),
  nextFollowUp: optionalText(40),
  status: optionalText(40),
  notes: optionalText(5000),
  convertedAt: optionalText(40),
});

export const userSheetSchema = z.object({
  id: z.string().trim().max(120).optional(),
  name: z.string().trim().min(1, "User name is required.").max(180),
  email: optionalText(200),
  phone: optionalText(60),
  role: optionalText(60),
  designation: optionalText(120),
  department: optionalText(120),
  status: optionalText(40),
  allowedModules: optionalText(500),
  joiningDate: optionalText(40),
  lastLoginAt: optionalText(60),
});

export const outreachSheetSchema = z.object({
  id: z.string().trim().max(120).optional(),
  clientId: optionalText(120),
  clientName: optionalText(180),
  clientEmail: optionalText(200),
  companyName: optionalText(180),
  eligible: optionalText(20),
  optedOut: optionalText(20),
  replied: optionalText(20),
  dailyStatus: optionalText(40),
  dailySentAt: optionalText(60),
  followUpDueAt: optionalText(60),
  followUpStatus: optionalText(40),
  followUpSentAt: optionalText(60),
  lastError: optionalText(500),
  notes: optionalText(2000),
  status: optionalText(40),
});

export function validateSheetInput(
  key: SheetKey,
  input: Record<string, unknown>,
  partial = false,
): Record<string, string> {
  if (key === "credentials" || key === "users") {
    assertSafeCredentialPayload(input);
  }

  const schemaMap = {
    company: companySheetSchema,
    clients: clientSheetSchema,
    leads: leadSheetSchema,
    users: userSheetSchema,
    credentials: credentialSheetSchema,
    projects: projectSheetSchema,
    finance: financeSheetSchema,
    outreach: outreachSheetSchema,
  } as const;

  const baseSchema = schemaMap[key];
  const parsed = partial ? baseSchema.partial().safeParse(input) : baseSchema.safeParse(input);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new Error(first ? `${first.path.join(".") || "input"}: ${first.message}` : "Invalid record payload.");
  }

  const out: Record<string, string> = {};
  for (const [field, val] of Object.entries(parsed.data)) {
    if (val !== undefined && val !== null) {
      out[field] = String(val);
    }
  }
  return out;
}
