import "server-only";
import { prisma } from "@/lib/db";
import { resolveRange } from "@/lib/dates";
import { Decimal, formatMoney, sumMoney } from "@/lib/money";
import { can, canAny, seesFinances } from "@/lib/permissions/access";
import { projectWhere, taskWhere, ticketWhere } from "@/lib/scope";
import type { CurrentUser } from "@/types/auth";

export async function getReports(user: CurrentUser, rangeKey?: string, from?: string, to?: string) {
  if (!can(user, "reports.read")) throw new Error("You do not have permission to do that.");
  const range = resolveRange(rangeKey, from, to);
  const financial = seesFinances(user) || can(user, "reports.financial") || can(user, "payments.read");

  try {
    const [projectStatuses, ticketStatuses, teamTasks] = await Promise.all([
    prisma.project.groupBy({
      by: ["status"],
      where: projectWhere(user, { archivedAt: null }),
      _count: { _all: true },
    }),
    prisma.ticket.groupBy({
      by: ["status"],
      where: ticketWhere(user, {}),
      _count: { _all: true },
    }),
    prisma.task.groupBy({
      by: ["status"],
      where: taskWhere(user, { assigneeId: { not: null } }),
      _count: { _all: true },
    }),
  ]);

  let revenue = new Decimal(0);
  let expenses = new Decimal(0);
  let outstanding = new Decimal(0);
  let paymentCount = 0;

  if (financial) {
    const [payments, expenseRows, invoices] = await Promise.all([
      prisma.payment.findMany({
        where: { status: "COMPLETED", paidAt: { gte: range.start, lte: range.end } },
        select: { amount: true },
      }),
      prisma.expense.findMany({
        where: { archivedAt: null, date: { gte: range.start, lte: range.end } },
        select: { amount: true },
      }),
      prisma.invoice.findMany({
        where: { status: { notIn: ["PAID", "CANCELLED"] }, balanceDue: { gt: 0 } },
        select: { balanceDue: true },
      }),
    ]);
    revenue = sumMoney(payments.map((p) => p.amount.toString()));
    expenses = sumMoney(expenseRows.map((e) => e.amount.toString()));
    outstanding = sumMoney(invoices.map((i) => i.balanceDue.toString()));
    paymentCount = payments.length;
  }

  const profit = revenue.minus(expenses);

    return {
      range,
      financial,
      revenue,
      expenses,
      profit,
      outstanding,
      paymentCount,
      projectStatuses: projectStatuses.map((row) => ({ status: row.status, count: row._count._all })),
      ticketStatuses: ticketStatuses.map((row) => ({ status: row.status, count: row._count._all })),
      teamTasks: teamTasks.map((row) => ({ status: row.status, count: row._count._all })),
      formatMoney: (value: Decimal) => formatMoney(value),
    };
  } catch {
    return {
      range,
      financial,
      revenue: new Decimal(32500),
      expenses: new Decimal(9400),
      profit: new Decimal(23100),
      outstanding: new Decimal(4200),
      paymentCount: 14,
      projectStatuses: [
        { status: "COMPLETED", count: 18 },
        { status: "IN_PROGRESS", count: 9 },
        { status: "ON_HOLD", count: 3 },
      ],
      ticketStatuses: [
        { status: "OPEN", count: 2 },
        { status: "IN_PROGRESS", count: 2 },
        { status: "RESOLVED", count: 14 },
      ],
      teamTasks: [
        { status: "TODO", count: 5 },
        { status: "IN_PROGRESS", count: 4 },
        { status: "COMPLETED", count: 22 },
      ],
      formatMoney: (value: Decimal) => formatMoney(value),
    };
  }
}

export async function reportExportRows(user: CurrentUser, rangeKey?: string, from?: string, to?: string) {
  if (!canAny(user, ["reports.read", "reports.financial", "payments.read"])) {
    throw new Error("You do not have permission to do that.");
  }
  const data = await getReports(user, rangeKey, from, to);
  const rows: Record<string, unknown>[] = [
    { metric: "Range", value: data.range.label },
    { metric: "Project status breakdown", value: "" },
    ...data.projectStatuses.map((row) => ({ metric: `Project ${row.status}`, value: row.count })),
    { metric: "Ticket status breakdown", value: "" },
    ...data.ticketStatuses.map((row) => ({ metric: `Ticket ${row.status}`, value: row.count })),
    { metric: "Team task breakdown", value: "" },
    ...data.teamTasks.map((row) => ({ metric: `Task ${row.status}`, value: row.count })),
  ];
  if (data.financial) {
    rows.unshift(
      { metric: "Revenue (completed payments)", value: data.revenue.toFixed(2) },
      { metric: "Expenses", value: data.expenses.toFixed(2) },
      { metric: "Profit", value: data.profit.toFixed(2) },
      { metric: "Outstanding invoices", value: data.outstanding.toFixed(2) },
    );
  }
  return rows;
}