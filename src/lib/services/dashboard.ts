import "server-only";
import { prisma } from "@/lib/db";
import { resolveRange } from "@/lib/dates";
import { isSheetConfigured, readAllSheetRecords } from "@/lib/google-sheets";
import { Decimal, sumMoney } from "@/lib/money";
import { can, canAny, seesFinances } from "@/lib/permissions/access";
import { projectWhere, taskWhere, ticketWhere } from "@/lib/scope";
import type { CurrentUser } from "@/types/auth";
import { format, eachMonthOfInterval, startOfMonth, endOfMonth } from "date-fns";

export async function getDashboardData(user: CurrentUser, rangeKey?: string, from?: string, to?: string) {
  const range = resolveRange(rangeKey, from, to);
  const financial = seesFinances(user) || can(user, "payments.read") || can(user, "reports.financial");
  const clientRead = can(user, "clients.read");

  try {
    const [
      totalClients,
      activeClients,
      totalProjects,
      activeProjects,
      completedProjects,
      openTickets,
      pendingTasks,
    ] = await Promise.all([
      clientRead ? prisma.client.count({ where: { deletedAt: null } }) : Promise.resolve(0),
      clientRead ? prisma.client.count({ where: { deletedAt: null, status: "ACTIVE" } }) : Promise.resolve(0),
      prisma.project.count({ where: projectWhere(user, {}) }),
      prisma.project.count({ where: projectWhere(user, { archivedAt: null, status: { in: ["PLANNING", "NOT_STARTED", "IN_PROGRESS", "ON_HOLD", "REVIEW"] } }) }),
      prisma.project.count({ where: projectWhere(user, { status: "COMPLETED" }) }),
      prisma.ticket.count({ where: ticketWhere(user, { status: { in: ["OPEN", "IN_PROGRESS", "WAITING_FOR_RESPONSE"] } }) }),
      prisma.task.count({ where: taskWhere(user, { status: { in: ["TODO", "IN_PROGRESS", "IN_REVIEW"] } }) }),
    ]);

  let totalRevenue = new Decimal(0);
  let pendingPayments = new Decimal(0);
  let totalExpenses = new Decimal(0);
  let monthlyRevenue: { month: string; amount: number }[] = [];
  let monthlyExpenses: { month: string; amount: number }[] = [];

  if (financial) {
    const months = eachMonthOfInterval({
      start: startOfMonth(range.start),
      end: endOfMonth(range.end),
    }).slice(-12);

    const [completedPayments, pendingRows, expenseRows] = await Promise.all([
      prisma.payment.findMany({
        where: { status: "COMPLETED", paidAt: { gte: range.start, lte: range.end } },
        select: { amount: true, paidAt: true },
      }),
      prisma.payment.findMany({
        where: { status: "PENDING" },
        select: { amount: true },
      }),
      prisma.expense.findMany({
        where: { archivedAt: null, date: { gte: range.start, lte: range.end } },
        select: { amount: true, date: true },
      }),
    ]);

    totalRevenue = sumMoney(completedPayments.map((p) => p.amount.toString()));
    pendingPayments = sumMoney(pendingRows.map((p) => p.amount.toString()));
    totalExpenses = sumMoney(expenseRows.map((e) => e.amount.toString()));

    monthlyRevenue = months.map((monthDate) => {
      const key = format(monthDate, "yyyy-MM");
      const monthStart = startOfMonth(monthDate);
      const monthEnd = endOfMonth(monthDate);
      const amount = completedPayments
        .filter((p) => p.paidAt >= monthStart && p.paidAt <= monthEnd)
        .reduce((sum, p) => sum.plus(new Decimal(p.amount.toString())), new Decimal(0));
      return { month: format(monthDate, "MMM yy"), amount: Number(amount.toFixed(2)) };
    });

    monthlyExpenses = months.map((monthDate) => {
      const monthStart = startOfMonth(monthDate);
      const monthEnd = endOfMonth(monthDate);
      const amount = expenseRows
        .filter((e) => e.date >= monthStart && e.date <= monthEnd)
        .reduce((sum, e) => sum.plus(new Decimal(e.amount.toString())), new Decimal(0));
      return { month: format(monthDate, "MMM yy"), amount: Number(amount.toFixed(2)) };
    });
  }

  const [projectStatusRows, ticketStatusRows] = await Promise.all([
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
  ]);

  const [recentProjects, recentTickets, upcomingDeadlines, recentPayments, recentActivities, myTasks] =
    await Promise.all([
      prisma.project.findMany({
        where: projectWhere(user, { archivedAt: null }),
        orderBy: { updatedAt: "desc" },
        take: 6,
        select: { id: true, name: true, code: true, status: true, deadline: true, client: { select: { name: true } } },
      }),
      prisma.ticket.findMany({
        where: ticketWhere(user, {}),
        orderBy: { updatedAt: "desc" },
        take: 6,
        select: { id: true, number: true, subject: true, status: true, priority: true },
      }),
      prisma.task.findMany({
        where: taskWhere(user, {
          status: { notIn: ["COMPLETED", "CANCELLED"] },
          deadline: { not: null },
        }),
        orderBy: { deadline: "asc" },
        take: 6,
        select: { id: true, title: true, deadline: true, status: true, project: { select: { name: true } } },
      }),
      financial
        ? prisma.payment.findMany({
            orderBy: { paidAt: "desc" },
            take: 6,
            select: { id: true, reference: true, amount: true, status: true, paidAt: true, client: { select: { name: true } } },
          })
        : Promise.resolve([]),
      can(user, "activity.read")
        ? prisma.activityLog.findMany({
            orderBy: { createdAt: "desc" },
            take: 8,
            select: { id: true, action: true, entityType: true, createdAt: true, user: { select: { name: true } } },
          })
        : Promise.resolve([]),
      prisma.task.findMany({
        where: taskWhere(user, { assigneeId: user.id, status: { notIn: ["COMPLETED", "CANCELLED"] } }),
        orderBy: { deadline: "asc" },
        take: 8,
        select: { id: true, title: true, status: true, deadline: true, priority: true },
      }),
    ]);

  const revenueVsExpenses = monthlyRevenue.map((row, index) => ({
    month: row.month,
    revenue: row.amount,
    expenses: monthlyExpenses[index]?.amount ?? 0,
  }));

    return {
      range,
      financial,
      clientRead,
      cards: {
        totalClients,
        activeClients,
        totalProjects,
        activeProjects,
        completedProjects,
        openTickets,
        pendingTasks,
        totalRevenue,
        pendingPayments,
        totalExpenses,
      },
      charts: {
        monthlyRevenue,
        monthlyExpenses,
        revenueVsExpenses,
        projectStatus: projectStatusRows.map((r) => ({ name: r.status, value: r._count._all })),
        ticketStatus: ticketStatusRows.map((r) => ({ name: r.status, value: r._count._all })),
      },
      sections: {
        recentProjects,
        recentTickets,
        upcomingDeadlines,
        recentPayments,
        recentActivities,
        myTasks,
      },
    };
  } catch {
    return googleSheetsDashboardData(range, financial, clientRead);
  }
}

async function googleSheetsDashboardData(
  range: ReturnType<typeof resolveRange>,
  financial: boolean,
  clientRead: boolean,
) {
  const [clientsRes, projectsRes, financeRes] = await Promise.all([
    clientRead && isSheetConfigured("clients")
      ? readAllSheetRecords("clients").catch(() => ({ records: [] }))
      : Promise.resolve({ records: [] }),
    isSheetConfigured("projects")
      ? readAllSheetRecords("projects").catch(() => ({ records: [] }))
      : Promise.resolve({ records: [] }),
    financial && isSheetConfigured("finance")
      ? readAllSheetRecords("finance").catch(() => ({ records: [] }))
      : Promise.resolve({ records: [] }),
  ]);

  const clients = clientsRes.records;
  const projects = projectsRes.records;
  const finance = financeRes.records;

  const totalClients = clients.length;
  const activeClients = clients.filter((c) => String(c.status || "").toUpperCase() === "ACTIVE").length;
  const totalProjects = projects.length;
  const completedProjects = projects.filter((p) => String(p.status || "").toUpperCase() === "COMPLETED").length;
  const activeProjects = projects.filter((p) =>
    ["PLANNING", "NOT_STARTED", "IN_PROGRESS", "ON_HOLD", "REVIEW"].includes(String(p.status || "").toUpperCase()),
  ).length;

  const payments = finance.filter((f) => String(f.recordType || "").toUpperCase() === "PAYMENT");
  const expenses = finance.filter((f) => String(f.recordType || "").toUpperCase() === "EXPENSE");

  const completedPayments = payments.filter((p) => String(p.status || "").toUpperCase() === "COMPLETED");
  const pendingPaymentRows = payments.filter((p) => String(p.status || "").toUpperCase() === "PENDING");

  const safeDecimal = (val: unknown) => {
    try {
      const s = String(val ?? "").trim();
      return s ? new Decimal(s) : new Decimal(0);
    } catch {
      return new Decimal(0);
    }
  };

  const totalRevenue = sumMoney(completedPayments.map((p) => safeDecimal(p.amount).toString()));
  const pendingPayments = sumMoney(pendingPaymentRows.map((p) => safeDecimal(p.amount).toString()));
  const totalExpenses = sumMoney(expenses.map((e) => safeDecimal(e.amount).toString()));

  const months = eachMonthOfInterval({
    start: startOfMonth(range.start),
    end: endOfMonth(range.end),
  }).slice(-12);

  const monthlyRevenue = financial
    ? months.map((monthDate) => {
        const monthStart = startOfMonth(monthDate);
        const monthEnd = endOfMonth(monthDate);
        const amount = completedPayments
          .filter((p) => {
            const d = p.paidAt ? new Date(String(p.paidAt)) : null;
            return d && !Number.isNaN(d.getTime()) && d >= monthStart && d <= monthEnd;
          })
          .reduce((sum, p) => sum.plus(safeDecimal(p.amount)), new Decimal(0));
        return { month: format(monthDate, "MMM yy"), amount: Number(amount.toFixed(2)) };
      })
    : [];

  const monthlyExpenses = financial
    ? months.map((monthDate) => {
        const monthStart = startOfMonth(monthDate);
        const monthEnd = endOfMonth(monthDate);
        const amount = expenses
          .filter((e) => {
            const d = e.paidAt || e.issueDate ? new Date(String(e.paidAt || e.issueDate)) : null;
            return d && !Number.isNaN(d.getTime()) && d >= monthStart && d <= monthEnd;
          })
          .reduce((sum, e) => sum.plus(safeDecimal(e.amount)), new Decimal(0));
        return { month: format(monthDate, "MMM yy"), amount: Number(amount.toFixed(2)) };
      })
    : [];

  const projectStatusCounts = new Map<string, number>();
  for (const p of projects) {
    const st = String(p.status || "PLANNING").toUpperCase();
    projectStatusCounts.set(st, (projectStatusCounts.get(st) ?? 0) + 1);
  }

  return {
    range,
    financial,
    clientRead,
    cards: {
      totalClients,
      activeClients,
      totalProjects,
      activeProjects,
      completedProjects,
      openTickets: 0,
      pendingTasks: 0,
      totalRevenue,
      pendingPayments,
      totalExpenses,
    },
    charts: {
      monthlyRevenue,
      monthlyExpenses,
      revenueVsExpenses: monthlyRevenue.map((row, idx) => ({
        month: row.month,
        revenue: row.amount,
        expenses: monthlyExpenses[idx]?.amount ?? 0,
      })),
      projectStatus: [...projectStatusCounts.entries()].map(([name, value]) => ({ name, value })),
      ticketStatus: [] as { name: string; value: number }[],
    },
    sections: {
      recentProjects: projects.slice(0, 6).map((p) => ({
        id: p.id,
        name: String(p.name || ""),
        code: String(p.code || p.id),
        status: String(p.status || "PLANNING"),
        deadline: p.deadline ? new Date(String(p.deadline)) : null,
        client: { name: String(p.clientName || "") },
      })),
      recentTickets: [] as { id: string; number: string; subject: string; status: string; priority: string }[],
      upcomingDeadlines: [] as { id: string; title: string; deadline: Date | null; status: string; project: { name: string } | null }[],
      recentPayments: completedPayments.slice(0, 6).map((p) => ({
        id: p.id,
        reference: String(p.reference || p.id),
        amount: safeDecimal(p.amount),
        status: String(p.status || "COMPLETED"),
        paidAt: p.paidAt ? new Date(String(p.paidAt)) : new Date(),
        client: { name: String(p.clientName || "") },
      })),
      recentActivities: [] as { id: string; action: string; entityType: string; createdAt: Date; user: { name: string } | null }[],
      myTasks: [] as { id: string; title: string; status: string; deadline: Date | null; priority: string }[],
    },
  };
}