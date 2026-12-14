import "server-only";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/db";
import {
  syncClientToSheet,
  syncExpenseToSheet,
  syncInvoiceToSheet,
  syncLeadToSheet,
  syncPaymentToSheet,
  syncProjectToSheet,
} from "@/lib/google-sheets";
import { can } from "@/lib/permissions/access";
import { createCalendarEvent } from "@/lib/services/calendar";
import { createClient } from "@/lib/services/clients";
import { createExpense } from "@/lib/services/expenses";
import { createInvoice } from "@/lib/services/invoices";
import { createLead } from "@/lib/services/leads";
import { createPayment } from "@/lib/services/payments";
import { createProject } from "@/lib/services/projects";
import { createTask } from "@/lib/services/tasks";
import { createTicket } from "@/lib/services/tickets";
import {
  clientSchema,
  eventSchema,
  expenseSchema,
  invoiceSchema,
  leadSchema,
  paymentSchema,
  projectSchema,
  taskSchema,
  ticketSchema,
} from "@/lib/validation/schemas";
import type { CurrentUser } from "@/types/auth";
import {
  cleanEmail,
  cleanMoneyValue,
  normalizeDate,
  normalizeDateTime,
  normalizeEnum,
  pickField,
  type ImportModule,
  type RawImportRow,
} from "./parser";

const MAX_ROWS_PER_IMPORT = 500;

export const MODULE_IMPORT_PERMISSION: Record<ImportModule, string> = {
  clients: "clients.create",
  leads: "leads.create",
  projects: "projects.create",
  tasks: "tasks.create",
  tickets: "tickets.create",
  invoices: "invoices.create",
  payments: "payments.create",
  expenses: "expenses.create",
  calendar: "calendar.create",
};

export const MODULE_REVALIDATE_PATHS: Record<ImportModule, string[]> = {
  clients: ["/dashboard", "/dashboard/clients"],
  leads: ["/dashboard", "/dashboard/leads"],
  projects: ["/dashboard", "/dashboard/projects"],
  tasks: ["/dashboard", "/dashboard/tasks"],
  tickets: ["/dashboard", "/dashboard/tickets"],
  invoices: ["/dashboard", "/dashboard/invoices", "/dashboard/reports"],
  payments: ["/dashboard", "/dashboard/payments", "/dashboard/invoices", "/dashboard/reports"],
  expenses: ["/dashboard", "/dashboard/expenses", "/dashboard/reports"],
  calendar: ["/dashboard", "/dashboard/calendar"],
};

export interface ImportSummary {
  module: ImportModule;
  total: number;
  imported: number;
  failed: number;
  errors: { row: number; error: string }[];
}

interface LookupMaps {
  clientById: Set<string>;
  clientByEmail: Map<string, string>;
  clientByName: Map<string, string>;
  projectById: Set<string>;
  projectByCode: Map<string, string>;
  projectByName: Map<string, string>;
  invoiceById: Set<string>;
  invoiceByNumber: Map<string, { id: string; clientId: string; projectId: string | null }>;
  userById: Set<string>;
  userByEmail: Map<string, string>;
  userByName: Map<string, string>;
}

async function buildLookups(): Promise<LookupMaps> {
  const [clients, projects, invoices, users] = await Promise.all([
    prisma.client.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, companyName: true, email: true },
    }),
    prisma.project.findMany({
      where: { archivedAt: null },
      select: { id: true, code: true, name: true },
    }),
    prisma.invoice.findMany({
      select: { id: true, number: true, clientId: true, projectId: true },
    }),
    prisma.user.findMany({
      where: { deletedAt: null, status: "ACTIVE" },
      select: { id: true, name: true, email: true },
    }),
  ]);

  const maps: LookupMaps = {
    clientById: new Set(),
    clientByEmail: new Map(),
    clientByName: new Map(),
    projectById: new Set(),
    projectByCode: new Map(),
    projectByName: new Map(),
    invoiceById: new Set(),
    invoiceByNumber: new Map(),
    userById: new Set(),
    userByEmail: new Map(),
    userByName: new Map(),
  };

  for (const c of clients) {
    maps.clientById.add(c.id);
    if (c.email) maps.clientByEmail.set(c.email.toLowerCase(), c.id);
    maps.clientByName.set(c.name.toLowerCase(), c.id);
    if (c.companyName) maps.clientByName.set(c.companyName.toLowerCase(), c.id);
  }
  for (const p of projects) {
    maps.projectById.add(p.id);
    maps.projectByCode.set(p.code.toLowerCase(), p.id);
    maps.projectByName.set(p.name.toLowerCase(), p.id);
  }
  for (const inv of invoices) {
    maps.invoiceById.add(inv.id);
    maps.invoiceByNumber.set(inv.number.toLowerCase(), {
      id: inv.id,
      clientId: inv.clientId,
      projectId: inv.projectId,
    });
  }
  for (const u of users) {
    maps.userById.add(u.id);
    maps.userByEmail.set(u.email.toLowerCase(), u.id);
    maps.userByName.set(u.name.toLowerCase(), u.id);
  }
  return maps;
}

function resolvePersonName(row: RawImportRow, aliases: string[]): string {
  const direct = pickField(row, aliases);
  if (direct) return direct;
  const first = pickField(row, ["firstName", "first_name", "fname"]);
  const last = pickField(row, ["lastName", "last_name", "lname"]);
  return [first, last].filter(Boolean).join(" ").trim();
}

async function resolveOrCreateClientId(
  user: CurrentUser,
  row: RawImportRow,
  maps: LookupMaps,
  allowCreate = false,
): Promise<string> {
  const id = pickField(row, ["clientId", "client_id"]);
  if (id && maps.clientById.has(id)) return id;

  const email = cleanEmail(pickField(row, ["clientEmail", "client_email"])).toLowerCase();
  if (email && maps.clientByEmail.has(email)) return maps.clientByEmail.get(email)!;

  const name = pickField(row, ["clientName", "client_name", "client", "customer", "customerName", "companyName", "company"]);
  if (name && maps.clientByName.has(name.toLowerCase())) {
    return maps.clientByName.get(name.toLowerCase())!;
  }

  if (allowCreate && (name || email) && can(user, "clients.create")) {
    const clientName = name.length >= 2 ? name : email.split("@")[0] || "Client";
    const parsed = clientSchema.parse({
      name: clientName,
      companyName: pickField(row, ["companyName", "company"]),
      email: email || "",
      phone: "",
      altPhone: "",
      website: "",
      country: "",
      city: "",
      address: "",
      type: "COMPANY",
      status: "ACTIVE",
      managerId: "",
      notes: "Auto-created during spreadsheet import",
    });
    const created = await createClient(user, parsed);
    await syncClientToSheet(created);
    maps.clientById.add(created.id);
    maps.clientByName.set(created.name.toLowerCase(), created.id);
    if (created.email) maps.clientByEmail.set(created.email.toLowerCase(), created.id);
    return created.id;
  }

  return "";
}

function resolveProjectId(row: RawImportRow, maps: LookupMaps): string {
  const id = pickField(row, ["projectId", "project_id"]);
  if (id && maps.projectById.has(id)) return id;
  const code = pickField(row, ["projectCode", "project_code"]).toLowerCase();
  if (code && maps.projectByCode.has(code)) return maps.projectByCode.get(code)!;
  const name = pickField(row, ["projectName", "project_name", "project"]).toLowerCase();
  if (name && maps.projectByName.has(name)) return maps.projectByName.get(name)!;
  return "";
}

function resolveUserId(row: RawImportRow, maps: LookupMaps, aliases: string[]): string {
  const raw = pickField(row, aliases);
  if (!raw) return "";
  if (maps.userById.has(raw)) return raw;
  const lower = cleanEmail(raw).toLowerCase();
  return maps.userByEmail.get(lower) || maps.userByName.get(lower) || "";
}

export async function importModuleRows(
  user: CurrentUser,
  mod: ImportModule,
  rows: RawImportRow[],
): Promise<ImportSummary> {
  const permission = MODULE_IMPORT_PERMISSION[mod];
  if (!can(user, permission)) {
    throw new Error("You do not have permission to import records into this module.");
  }
  if (rows.length === 0) {
    throw new Error("The uploaded file has no data rows.");
  }
  if (rows.length > MAX_ROWS_PER_IMPORT) {
    throw new Error(`Please import at most ${MAX_ROWS_PER_IMPORT} rows per file.`);
  }

  const maps = await buildLookups();
  const today = new Date().toISOString().slice(0, 10);
  const errors: { row: number; error: string }[] = [];
  let imported = 0;

  for (let idx = 0; idx < rows.length; idx += 1) {
    const row = rows[idx];
    const rowNum = idx + 2;

    try {
      if (mod === "clients") {
        const companyName = pickField(row, ["companyName", "company", "organization", "businessName", "business"]);
        const email = cleanEmail(pickField(row, ["email", "emailAddress", "contactEmail"]));
        const name =
          resolvePersonName(row, ["name", "clientName", "fullName", "contactName", "customer", "customerName"]) ||
          companyName ||
          (email ? email.split("@")[0] : "");

        const parsed = clientSchema.parse({
          name,
          companyName,
          email,
          phone: pickField(row, ["phone", "phoneNumber", "mobile", "contact", "tel", "whatsapp"]).slice(0, 40),
          altPhone: pickField(row, ["altPhone", "secondaryPhone"]).slice(0, 40),
          website: pickField(row, ["website", "url", "web"]).slice(0, 200),
          country: pickField(row, ["country"]).slice(0, 80),
          city: pickField(row, ["city", "location"]).slice(0, 80),
          address: pickField(row, ["address", "street"]).slice(0, 400),
          type: normalizeEnum(pickField(row, ["type", "clientType"]), ["INDIVIDUAL", "COMPANY"] as const, "COMPANY"),
          status: normalizeEnum(
            pickField(row, ["status"]),
            ["ACTIVE", "INACTIVE", "PROSPECT", "ARCHIVED"] as const,
            "ACTIVE",
          ),
          managerId: resolveUserId(row, maps, ["managerId", "managerEmail", "managerName", "manager"]),
          notes: pickField(row, ["notes", "description", "remarks", "comment"]),
        });
        const created = await createClient(user, parsed);
        await syncClientToSheet(created);
        maps.clientById.add(created.id);
        maps.clientByName.set(created.name.toLowerCase(), created.id);
        if (created.email) maps.clientByEmail.set(created.email.toLowerCase(), created.id);
        imported += 1;
      } else if (mod === "leads") {
        const company = pickField(row, ["company", "companyName", "business", "organization"]);
        const email = cleanEmail(pickField(row, ["email", "emailAddress", "contactEmail"]));
        const name =
          resolvePersonName(row, ["name", "leadName", "fullName", "contactName", "lead"]) ||
          company ||
          (email ? email.split("@")[0] : "");

        const parsed = leadSchema.parse({
          name,
          company,
          email,
          phone: pickField(row, ["phone", "phoneNumber", "mobile", "contact", "whatsapp"]).slice(0, 40),
          source: normalizeEnum(
            pickField(row, ["source", "leadSource", "channel"]),
            ["WEBSITE", "REFERRAL", "SOCIAL", "EMAIL", "PHONE", "ADVERTISEMENT", "OTHER"] as const,
            "WEBSITE",
          ),
          estimatedBudget: cleanMoneyValue(pickField(row, ["estimatedBudget", "budget", "value", "amount"])),
          interestedService: pickField(row, ["interestedService", "service", "interest"]).slice(0, 160),
          assignedUserId: resolveUserId(row, maps, ["assignedUserId", "assigneeEmail", "assigneeName", "assignee"]),
          nextFollowUp: normalizeDate(pickField(row, ["nextFollowUp", "followUp", "followUpDate", "date"])),
          notes: pickField(row, ["notes", "description", "remarks"]),
          status: normalizeEnum(
            pickField(row, ["status", "stage"]),
            ["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL_SENT", "NEGOTIATION", "WON", "LOST"] as const,
            "NEW",
          ),
        });
        const created = await createLead(user, parsed);
      await syncLeadToSheet(created);
        imported += 1;
      } else if (mod === "projects") {
        const clientId = await resolveOrCreateClientId(user, row, maps, true);
        if (!clientId) {
          throw new Error('Missing client. Include a "clientName", "clientEmail", or "clientId" column.');
        }
        const parsed = projectSchema.parse({
          name: pickField(row, ["name", "projectName", "title", "project"]),
          code: pickField(row, ["code", "projectCode"]),
          clientId,
          description: pickField(row, ["description", "notes", "scope"]),
          startDate: normalizeDate(pickField(row, ["startDate", "start"])),
          deadline: normalizeDate(pickField(row, ["deadline", "dueDate", "endDate"])),
          estimatedBudget: cleanMoneyValue(pickField(row, ["estimatedBudget", "budget"])),
          finalAmount: cleanMoneyValue(pickField(row, ["finalAmount", "amount", "price"])),
          managerId: resolveUserId(row, maps, ["managerId", "managerEmail", "managerName", "manager"]),
          memberIds: [],
          priority: normalizeEnum(pickField(row, ["priority"]), ["LOW", "MEDIUM", "HIGH", "URGENT"] as const, "MEDIUM"),
          status: normalizeEnum(
            pickField(row, ["status"]),
            ["PLANNING", "NOT_STARTED", "IN_PROGRESS", "ON_HOLD", "REVIEW", "COMPLETED", "CANCELLED"] as const,
            "PLANNING",
          ),
        });
        const created = await createProject(user, parsed);
        await syncProjectToSheet(created);
        maps.projectById.add(created.id);
        maps.projectByCode.set(created.code.toLowerCase(), created.id);
        maps.projectByName.set(created.name.toLowerCase(), created.id);
        imported += 1;
      } else if (mod === "tasks") {
        const parsed = taskSchema.parse({
          title: pickField(row, ["title", "task", "taskName", "name"]),
          description: pickField(row, ["description", "notes", "details"]),
          projectId: resolveProjectId(row, maps),
          assigneeId: resolveUserId(row, maps, ["assigneeId", "assigneeEmail", "assigneeName", "assignee", "owner"]),
          deadline: normalizeDate(pickField(row, ["deadline", "dueDate", "date"])),
          priority: normalizeEnum(pickField(row, ["priority"]), ["LOW", "MEDIUM", "HIGH", "URGENT"] as const, "MEDIUM"),
          status: normalizeEnum(
            pickField(row, ["status"]),
            ["TODO", "IN_PROGRESS", "IN_REVIEW", "COMPLETED", "CANCELLED"] as const,
            "TODO",
          ),
        });
        await createTask(user, parsed);
        imported += 1;
      } else if (mod === "tickets") {
        const subject = pickField(row, ["subject", "title", "issue", "ticket"]);
        const parsed = ticketSchema.parse({
          subject,
          description: pickField(row, ["description", "details", "notes"]) || subject,
          clientId: await resolveOrCreateClientId(user, row, maps, false),
          projectId: resolveProjectId(row, maps),
          assigneeId: resolveUserId(row, maps, ["assigneeId", "assigneeEmail", "assigneeName", "assignee"]),
          dueDate: normalizeDate(pickField(row, ["dueDate", "deadline", "date"])),
          priority: normalizeEnum(pickField(row, ["priority"]), ["LOW", "MEDIUM", "HIGH", "URGENT"] as const, "MEDIUM"),
          status: normalizeEnum(
            pickField(row, ["status"]),
            ["OPEN", "IN_PROGRESS", "WAITING_FOR_RESPONSE", "RESOLVED", "CLOSED"] as const,
            "OPEN",
          ),
        });
        await createTicket(user, parsed);
        imported += 1;
      } else if (mod === "invoices") {
        const clientId = await resolveOrCreateClientId(user, row, maps, true);
        if (!clientId) {
          throw new Error('Missing client. Include a "clientName", "clientEmail", or "clientId" column.');
        }

        const rawItems = row.items;
        let items: { description: string; quantity: string; unitPrice: string }[];
        if (Array.isArray(rawItems) && rawItems.length > 0) {
          items = rawItems.map((it) => {
            const rec = (it && typeof it === "object" ? it : {}) as RawImportRow;
            return {
              description: pickField(rec, ["description", "title", "name"]) || "Service item",
              quantity: cleanMoneyValue(pickField(rec, ["quantity", "qty"]), "1"),
              unitPrice: cleanMoneyValue(pickField(rec, ["unitPrice", "price", "amount"]), "0"),
            };
          });
        } else {
          items = [
            {
              description: pickField(row, ["itemDescription", "description", "title", "service", "item"]) || "Professional Services",
              quantity: cleanMoneyValue(pickField(row, ["quantity", "qty"]), "1"),
              unitPrice: cleanMoneyValue(pickField(row, ["unitPrice", "price", "amount", "total", "subtotal"]), "0"),
            },
          ];
        }

        const issueDate = normalizeDate(pickField(row, ["issueDate", "date"])) || today;
        const dueDate = normalizeDate(pickField(row, ["dueDate", "deadline"])) || issueDate;

        const parsed = invoiceSchema.parse({
          clientId,
          projectId: resolveProjectId(row, maps),
          issueDate,
          dueDate,
          discount: cleanMoneyValue(pickField(row, ["discount"]), "0"),
          taxRate: cleanMoneyValue(pickField(row, ["taxRate", "tax"]), "0"),
          notes: pickField(row, ["notes"]),
          status: normalizeEnum(pickField(row, ["status"]), ["DRAFT", "SENT", "CANCELLED"] as const, "DRAFT"),
          items,
        });
        const created = await createInvoice(user, parsed);
        await syncInvoiceToSheet(created);
        imported += 1;
      } else if (mod === "payments") {
        const invNum = pickField(row, ["invoiceNumber", "invoice"]).toLowerCase();
        const linkedInv = invNum ? maps.invoiceByNumber.get(invNum) : undefined;
        const invoiceId = pickField(row, ["invoiceId"]) || linkedInv?.id || "";
        const clientId = (await resolveOrCreateClientId(user, row, maps, true)) || linkedInv?.clientId || "";
        if (!clientId) {
          throw new Error('Missing client. Include a "clientName", "clientId", or "invoiceNumber" column.');
        }

        const parsed = paymentSchema.parse({
          idempotencyKey: randomUUID(),
          clientId,
          invoiceId: invoiceId && maps.invoiceById.has(invoiceId) ? invoiceId : "",
          projectId: resolveProjectId(row, maps) || linkedInv?.projectId || "",
          amount: cleanMoneyValue(pickField(row, ["amount", "total", "paid"])),
          method: normalizeEnum(
            pickField(row, ["method", "paymentMethod"]),
            ["BANK_TRANSFER", "CASH", "CARD", "PAYPAL", "STRIPE", "OTHER"] as const,
            "BANK_TRANSFER",
          ),
          status: normalizeEnum(
            pickField(row, ["status"]),
            ["PENDING", "COMPLETED", "FAILED", "REFUNDED"] as const,
            "COMPLETED",
          ),
          paidAt: normalizeDate(pickField(row, ["paidAt", "date", "paymentDate"])) || today,
          notes: pickField(row, ["notes"]),
        });
        const created = await createPayment(user, parsed);
        await syncPaymentToSheet(created);
        imported += 1;
      } else if (mod === "expenses") {
        const parsed = expenseSchema.parse({
          title: pickField(row, ["title", "name", "expense", "description"]),
          category: normalizeEnum(
            pickField(row, ["category", "type"]),
            ["SOFTWARE", "HOSTING", "MARKETING", "SALARIES", "OFFICE", "HARDWARE", "OTHER"] as const,
            "OTHER",
          ),
          amount: cleanMoneyValue(pickField(row, ["amount", "cost", "total", "price"])),
          date: normalizeDate(pickField(row, ["date", "expenseDate"])) || today,
          method: normalizeEnum(
            pickField(row, ["method", "paymentMethod"]),
            ["BANK_TRANSFER", "CASH", "CARD", "PAYPAL", "STRIPE", "OTHER"] as const,
            "BANK_TRANSFER",
          ),
          description: pickField(row, ["description", "notes"]),
        });
        const created = await createExpense(user, parsed);
        await syncExpenseToSheet(created);
        imported += 1;
      } else if (mod === "calendar") {
        const startAt = normalizeDateTime(pickField(row, ["startAt", "start", "date"])) || `${today}T09:00`;
        const endAt = normalizeDateTime(pickField(row, ["endAt", "end"])) || `${startAt.slice(0, 10)}T10:00`;
        const parsed = eventSchema.parse({
          title: pickField(row, ["title", "name", "event", "subject"]),
          description: pickField(row, ["description", "notes"]),
          startAt,
          endAt,
          type: normalizeEnum(pickField(row, ["type", "eventType"]), ["MEETING", "REMINDER", "OTHER"] as const, "MEETING"),
          clientId: await resolveOrCreateClientId(user, row, maps, false),
          projectId: resolveProjectId(row, maps),
          ownerId: resolveUserId(row, maps, ["ownerId", "ownerEmail", "ownerName", "owner"]),
        });
        await createCalendarEvent(user, parsed);
        imported += 1;
      }
    } catch (error) {
      const detectedCols = Object.keys(row).filter(Boolean).slice(0, 6).join(", ");
      const message =
        error &&
        typeof error === "object" &&
        "issues" in error &&
        Array.isArray((error as { issues: { message: string; path: string[] }[] }).issues)
          ? (error as { issues: { message: string; path: string[] }[] }).issues
              .map((i) => `${i.path.join(".") || "field"}: ${i.message}`)
              .join("; ") + (detectedCols ? ` (found columns: ${detectedCols})` : "")
          : error instanceof Error
            ? error.message
            : "Invalid row";
      errors.push({ row: rowNum, error: message });
    }
  }

  return {
    module: mod,
    total: rows.length,
    imported,
    failed: errors.length,
    errors: errors.slice(0, 50),
  };
}
