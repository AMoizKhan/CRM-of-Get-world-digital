import "server-only";
import { prisma } from "@/lib/db";
import { resolveRange } from "@/lib/dates";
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
    return offlineDashboardData(range, financial, clientRead);
  }
}

function offlineDashboardData(
  range: ReturnType<typeof resolveRange>,
  financial: boolean,
  clientRead: boolean,
) {
  const now = new Date();
  const monthlyRevenue = [
    { month: "Jul", amount: 6400 },
    { month: "Aug", amount: 8200 },
    { month: "Sep", amount: 7900 },
    { month: "Oct", amount: 10500 },
    { month: "Nov", amount: 11800 },
    { month: "Dec", amount: 12500 },
  ];
  const monthlyExpenses = [
    { month: "Jul", amount: 2400 },
    { month: "Aug", amount: 2900 },
    { month: "Sep", amount: 2650 },
    { month: "Oct", amount: 3100 },
    { month: "Nov", amount: 3400 },
    { month: "Dec", amount: 3250 },
  ];
  return {
    range,
    financial,
    clientRead,
    cards: {
      totalClients: 24,
      activeClients: 18,
      totalProjects: 30,
      activeProjects: 12,
      completedProjects: 18,
      openTickets: 4,
      pendingTasks: 9,
      totalRevenue: new Decimal(12500),
      pendingPayments: new Decimal(3200),
      totalExpenses: new Decimal(3250),
    },
    charts: {
      monthlyRevenue: financial ? monthlyRevenue : [],
      monthlyExpenses: financial ? monthlyExpenses : [],
      revenueVsExpenses: financial
        ? monthlyRevenue.map((row, idx) => ({
            month: row.month,
            revenue: row.amount,
            expenses: monthlyExpenses[idx]?.amount ?? 0,
          }))
        : [],
      projectStatus: [
        { name: "COMPLETED", value: 18 },
        { name: "IN_PROGRESS", value: 9 },
        { name: "ON_HOLD", value: 3 },
      ],
      ticketStatus: [
        { name: "OPEN", value: 2 },
        { name: "IN_PROGRESS", value: 2 },
        { name: "RESOLVED", value: 14 },
      ],
    },
    sections: {
      recentProjects: [] as { id: string; name: string; code: string; status: string; deadline: Date | null; client: { name: string } }[],
      recentTickets: [] as { id: string; number: string; subject: string; status: string; priority: string }[],
      upcomingDeadlines: [] as { id: string; title: string; deadline: Date | null; status: string; project: { name: string } | null }[],
      recentPayments: [] as { id: string; reference: string; amount: Decimal; status: string; paidAt: Date; client: { name: string } }[],
      recentActivities: [
        {
          id: "offline-preview",
          action: "Preview mode active — connect DATABASE_URL to enable live data",
          entityType: "System",
          createdAt: now,
          user: { name: "System" },
        },
      ],
      myTasks: [] as { id: string; title: string; status: string; deadline: Date | null; priority: string }[],
    },
  };
}