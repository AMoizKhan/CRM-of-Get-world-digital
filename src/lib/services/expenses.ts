import "server-only";
import { prisma } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { isSheetConfigured, listSheetRecords } from "@/lib/google-sheets";
import { Decimal } from "@/lib/money";
import { saveUpload } from "@/lib/files";
import { money, moneyString } from "@/lib/money";
import { can } from "@/lib/permissions/access";
import { emptyToNull } from "@/lib/utils";
import { asDate } from "@/lib/values";
import type { ExpenseInput } from "@/lib/validation/schemas";
import type { CurrentUser } from "@/types/auth";
import type { ExpenseCategory, Prisma } from "../../../generated/prisma/client";

const CATEGORIES: ExpenseCategory[] = ["SOFTWARE", "HOSTING", "MARKETING", "SALARIES", "OFFICE", "HARDWARE", "OTHER"];

function assertCan(user: CurrentUser, permission: string) {
  if (!can(user, permission)) throw new Error("You do not have permission to do that.");
}

function isCategory(value: string): value is ExpenseCategory {
  return CATEGORIES.includes(value as ExpenseCategory);
}

function requiredDate(value: string) {
  const date = asDate(value);
  if (!date) throw new Error("Choose a valid date.");
  return date;
}

function whereFor(query: { q?: string; status?: string; category?: string; from?: string; to?: string }): Prisma.ExpenseWhereInput {
  const from = query.from ? asDate(query.from) : null;
  const to = query.to ? asDate(query.to) : null;
  return {
    ...(query.status === "ARCHIVED" ? { archivedAt: { not: null } } : {}),
    ...(query.status === "ACTIVE" ? { archivedAt: null } : {}),
    ...(query.category && isCategory(query.category) ? { category: query.category } : {}),
    ...(from || to
      ? {
          date: {
            ...(from ? { gte: from } : {}),
            ...(to ? { lte: to } : {}),
          },
        }
      : {}),
    ...(query.q
      ? {
          OR: [
            { title: { contains: query.q, mode: "insensitive" } },
            { description: { contains: query.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
}

function expenseData(input: ExpenseInput) {
  return {
    title: input.title.trim(),
    category: input.category,
    amount: moneyString(money(input.amount)),
    date: requiredDate(input.date),
    method: input.method,
    description: emptyToNull(input.description),
  };
}

export async function listExpenses(
  user: CurrentUser,
  query: { q?: string; status?: string; category?: string; from?: string; to?: string; skip: number; pageSize: number },
) {
  assertCan(user, "expenses.read");
  const where = whereFor(query);
  try {
    const [items, total] = await Promise.all([
      prisma.expense.findMany({
        where,
        skip: query.skip,
        take: query.pageSize,
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        select: {
          id: true,
          title: true,
          category: true,
          amount: true,
          date: true,
          method: true,
          archivedAt: true,
          createdBy: { select: { name: true } },
        },
      }),
      prisma.expense.count({ where }),
    ]);
    return { items, total };
  } catch {
    if (!isSheetConfigured("finance")) return { items: [], total: 0 };
    const page = Math.floor(query.skip / Math.max(1, query.pageSize)) + 1;
    const sheet = await listSheetRecords("finance", {
      q: query.q,
      recordType: "EXPENSE",
      page,
      pageSize: query.pageSize,
    }).catch(() => ({ items: [], total: 0 }));
    return {
      items: sheet.items.map((r) => ({
        id: r.id,
        title: String(r.title || ""),
        category: (String(r.category || "OTHER").toUpperCase() as "SALARY" | "SOFTWARE" | "HOSTING" | "OFFICE" | "MARKETING" | "CONTRACTOR" | "OTHER"),
        amount: new Decimal(String(r.amount || "0")),
        date: r.paidAt || r.issueDate ? new Date(String(r.paidAt || r.issueDate)) : new Date(),
        method: (String(r.method || "BANK_TRANSFER").toUpperCase() as "BANK_TRANSFER" | "CASH" | "CARD" | "ONLINE" | "CHECK" | "OTHER"),
        archivedAt: r.deletedAt ? new Date(r.deletedAt) : null,
        createdBy: null,
      })),
      total: sheet.total,
    };
  }
}

export async function getExpense(user: CurrentUser, id: string) {
  assertCan(user, "expenses.read");
  return prisma.expense.findUnique({
    where: { id },
    include: {
      createdBy: { select: { id: true, name: true } },
      documents: {
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
        select: { id: true, originalName: true, mimeType: true, createdAt: true },
      },
    },
  });
}

export async function createExpense(user: CurrentUser, input: ExpenseInput) {
  assertCan(user, "expenses.create");
  const expense = await prisma.expense.create({
    data: { ...expenseData(input), createdById: user.id },
  });
  await logActivity({
    userId: user.id,
    action: "expense.created",
    entityType: "Expense",
    entityId: expense.id,
    metadata: { title: expense.title },
  });
  return expense;
}

export async function updateExpense(user: CurrentUser, id: string, input: ExpenseInput) {
  assertCan(user, "expenses.update");
  const existing = await prisma.expense.findUnique({ where: { id }, select: { id: true, archivedAt: true } });
  if (!existing) throw new Error("Expense not found.");
  if (existing.archivedAt) throw new Error("Archived expenses cannot be edited.");
  const expense = await prisma.expense.update({ where: { id }, data: expenseData(input) });
  await logActivity({
    userId: user.id,
    action: "expense.updated",
    entityType: "Expense",
    entityId: id,
    metadata: { title: expense.title },
  });
  return expense;
}

export async function archiveExpense(user: CurrentUser, id: string) {
  assertCan(user, "expenses.delete");
  const existing = await prisma.expense.findUnique({ where: { id }, select: { id: true, title: true, archivedAt: true } });
  if (!existing) throw new Error("Expense not found.");
  if (existing.archivedAt) return existing;
  const expense = await prisma.expense.update({ where: { id }, data: { archivedAt: new Date() } });
  await logActivity({
    userId: user.id,
    action: "expense.archived",
    entityType: "Expense",
    entityId: id,
    metadata: { title: existing.title },
  });
  return expense;
}

export async function attachExpenseReceipt(user: CurrentUser, expenseId: string, file: File) {
  assertCan(user, "expenses.update");
  const expense = await prisma.expense.findFirst({ where: { id: expenseId, archivedAt: null }, select: { id: true } });
  if (!expense) throw new Error("Expense not found.");
  const saved = await saveUpload(file);
  const document = await prisma.document.create({
    data: {
      originalName: saved.originalName,
      storedName: saved.storedName,
      mimeType: saved.mimeType,
      size: saved.size,
      category: "RECEIPT",
      expenseId,
      uploadedById: user.id,
    },
    select: { id: true, originalName: true },
  });
  await logActivity({
    userId: user.id,
    action: "expense.receipt",
    entityType: "Expense",
    entityId: expenseId,
    metadata: { documentId: document.id, name: document.originalName },
  });
  return document;
}

export async function expensesForExport(user: CurrentUser) {
  assertCan(user, "expenses.read");
  return prisma.expense.findMany({
    orderBy: [{ date: "desc" }, { title: "asc" }],
    select: {
      title: true,
      category: true,
      amount: true,
      date: true,
      method: true,
      description: true,
      archivedAt: true,
    },
  });
}
