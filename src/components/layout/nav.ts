import {
  BarChart3,
  Bell,
  CalendarDays,
  CheckSquare,
  CreditCard,
  FileText,
  FolderKanban,
  FolderOpen,
  LayoutDashboard,
  Mail,
  ScrollText,
  Settings,
  Shield,
  Target,
  Ticket,
  UserCog,
  Users,
  UsersRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  any?: string[];
};

export const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: "Overview",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/dashboard/clients", label: "Clients", icon: Users, any: ["clients.read"] },
      { href: "/dashboard/projects", label: "Projects", icon: FolderKanban, any: ["projects.read", "projects.read.assigned"] },
      { href: "/dashboard/tasks", label: "Tasks", icon: CheckSquare, any: ["tasks.read", "tasks.read.assigned"] },
      { href: "/dashboard/leads", label: "Leads", icon: Target, any: ["leads.read"] },
      { href: "/dashboard/outreach", label: "Email Outreach", icon: Mail, any: ["outreach.read", "outreach.manage"] },
      { href: "/dashboard/tickets", label: "Tickets", icon: Ticket, any: ["tickets.read", "tickets.read.assigned"] },
    ],
  },
  {
    section: "Finance",
    items: [
      { href: "/dashboard/invoices", label: "Invoices", icon: FileText, any: ["invoices.read"] },
      { href: "/dashboard/payments", label: "Payments", icon: CreditCard, any: ["payments.read"] },
      { href: "/dashboard/expenses", label: "Expenses", icon: Wallet, any: ["expenses.read"] },
      { href: "/dashboard/reports", label: "Reports", icon: BarChart3, any: ["reports.read", "reports.financial"] },
    ],
  },
  {
    section: "Workspace",
    items: [
      { href: "/dashboard/team", label: "Team", icon: UsersRound, any: ["team.read"] },
      { href: "/dashboard/calendar", label: "Calendar", icon: CalendarDays, any: ["calendar.read"] },
      { href: "/dashboard/documents", label: "Documents", icon: FolderOpen, any: ["documents.read"] },
      { href: "/dashboard/notifications", label: "Notifications", icon: Bell, any: ["notifications.read"] },
      { href: "/dashboard/activity-logs", label: "Activity Logs", icon: ScrollText, any: ["activity.read"] },
    ],
  },
  {
    section: "System",
    items: [
      { href: "/dashboard/users", label: "Users", icon: UserCog, any: ["users.read"] },
      { href: "/dashboard/roles", label: "Roles", icon: Shield, any: ["roles.read"] },
      { href: "/dashboard/settings", label: "Settings", icon: Settings, any: ["settings.read", "settings.manage"] },
    ],
  },
];
