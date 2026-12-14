export const PERMISSIONS = [
  ["clients.create", "Create clients", "clients"],
  ["clients.read", "View all clients", "clients"],
  ["clients.update", "Update clients", "clients"],
  ["clients.delete", "Archive clients", "clients"],
  ["leads.create", "Create leads", "leads"],
  ["leads.read", "View leads", "leads"],
  ["leads.update", "Update leads", "leads"],
  ["leads.delete", "Archive leads", "leads"],
  ["leads.convert", "Convert leads into clients", "leads"],
  ["projects.create", "Create projects", "projects"],
  ["projects.read", "View all projects", "projects"],
  ["projects.read.assigned", "View assigned projects", "projects"],
  ["projects.update", "Update projects", "projects"],
  ["projects.delete", "Archive projects", "projects"],
  ["tasks.create", "Create tasks", "tasks"],
  ["tasks.read", "View all tasks", "tasks"],
  ["tasks.read.assigned", "View assigned tasks", "tasks"],
  ["tasks.update", "Update tasks", "tasks"],
  ["tasks.delete", "Archive tasks", "tasks"],
  ["tickets.create", "Create tickets", "tickets"],
  ["tickets.read", "View all tickets", "tickets"],
  ["tickets.read.assigned", "View assigned tickets", "tickets"],
  ["tickets.update", "Update tickets", "tickets"],
  ["tickets.delete", "Archive tickets", "tickets"],
  ["tickets.internal", "Read and write internal ticket notes", "tickets"],
  ["invoices.read", "View invoices", "invoices"],
  ["invoices.create", "Create invoices", "invoices"],
  ["invoices.update", "Update invoices", "invoices"],
  ["payments.read", "View payments", "payments"],
  ["payments.create", "Record payments", "payments"],
  ["payments.update", "Update payments", "payments"],
  ["expenses.read", "View expenses", "expenses"],
  ["expenses.create", "Create expenses", "expenses"],
  ["expenses.update", "Update expenses", "expenses"],
  ["expenses.delete", "Archive expenses", "expenses"],
  ["documents.read", "View documents", "documents"],
  ["documents.create", "Upload documents", "documents"],
  ["documents.delete", "Archive documents", "documents"],
  ["calendar.read", "View the calendar", "calendar"],
  ["calendar.create", "Create calendar events", "calendar"],
  ["calendar.update", "Update calendar events", "calendar"],
  ["reports.read", "View operational reports", "reports"],
  ["reports.financial", "View financial reports", "reports"],
  ["notifications.read", "View own notifications", "notifications"],
  ["activity.read", "View activity logs", "activity"],
  ["users.create", "Create user accounts", "users"],
  ["users.read", "View user accounts", "users"],
  ["users.update", "Update user accounts", "users"],
  ["users.delete", "Deactivate user accounts", "users"],
  ["roles.read", "View roles", "roles"],
  ["roles.manage", "Manage role permissions", "roles"],
  ["settings.read", "View own settings", "settings"],
  ["settings.manage", "Manage company settings", "settings"],
  ["team.read", "View the team directory", "team"],
  ["team.create", "Add team members", "team"],
  ["team.update", "Update team members", "team"],
  ["outreach.read", "View email outreach campaigns and logs", "outreach"],
  ["outreach.manage", "Configure and send email outreach campaigns", "outreach"],
] as const;

export type PermissionKey = (typeof PERMISSIONS)[number][0];

export const ALL_PERMISSION_KEYS: PermissionKey[] = PERMISSIONS.map((item) => item[0]);

const ADMIN_EXCLUDED = new Set<PermissionKey>(["roles.manage", "settings.manage"]);

export const ROLE_PERMISSIONS: Record<"SUPER_ADMIN" | "ADMIN" | "TEAM_MEMBER", PermissionKey[]> = {
  SUPER_ADMIN: ALL_PERMISSION_KEYS,
  ADMIN: ALL_PERMISSION_KEYS.filter((key) => !ADMIN_EXCLUDED.has(key)),
  TEAM_MEMBER: [
    "projects.read.assigned",
    "tasks.read.assigned",
    "tasks.update",
    "tickets.read.assigned",
    "tickets.update",
    "documents.read",
    "documents.create",
    "calendar.read",
    "calendar.create",
    "notifications.read",
    "settings.read",
    "team.read",
  ],
};

export interface PermissionModuleDefinition {
  key: string;
  label: string;
  description: string;
  permissions: PermissionKey[];
  superAdminOnly?: boolean;
}

export const PERMISSION_MODULES: PermissionModuleDefinition[] = [
  { key: "clients", label: "Clients", description: "View, create, edit, archive & import clients", permissions: ["clients.create", "clients.read", "clients.update", "clients.delete"] },
  { key: "leads", label: "Leads", description: "Full access to leads, follow-ups & conversion", permissions: ["leads.create", "leads.read", "leads.update", "leads.delete", "leads.convert"] },
  { key: "outreach", label: "Email Outreach", description: "Scheduled daily emails, follow-ups, templates & logs", permissions: ["outreach.read", "outreach.manage"] },
  { key: "projects", label: "Projects", description: "Manage projects, milestones & comments", permissions: ["projects.create", "projects.read", "projects.read.assigned", "projects.update", "projects.delete"] },
  { key: "tasks", label: "Tasks", description: "Manage tasks, kanban & assignments", permissions: ["tasks.create", "tasks.read", "tasks.read.assigned", "tasks.update", "tasks.delete"] },
  { key: "tickets", label: "Tickets", description: "Manage support tickets & internal notes", permissions: ["tickets.create", "tickets.read", "tickets.read.assigned", "tickets.update", "tickets.delete", "tickets.internal"] },
  { key: "invoices", label: "Invoices", description: "Create, edit, PDF preview & email invoices", permissions: ["invoices.read", "invoices.create", "invoices.update"] },
  { key: "payments", label: "Payments", description: "Record and track client payments", permissions: ["payments.read", "payments.create", "payments.update"] },
  { key: "expenses", label: "Expenses", description: "Track company expenses & receipts", permissions: ["expenses.read", "expenses.create", "expenses.update", "expenses.delete"] },
  { key: "reports", label: "Reports", description: "Operational & financial analytics reports", permissions: ["reports.read", "reports.financial"] },
  { key: "team", label: "Team", description: "View and manage team directory", permissions: ["team.read", "team.create", "team.update"] },
  { key: "calendar", label: "Calendar", description: "View and schedule calendar events", permissions: ["calendar.read", "calendar.create", "calendar.update"] },
  { key: "documents", label: "Documents", description: "Upload, view & manage documents", permissions: ["documents.read", "documents.create", "documents.delete"] },
  { key: "notifications", label: "Notifications", description: "View personal reminders & alerts", permissions: ["notifications.read"] },
  { key: "activity", label: "Activity Logs", description: "Inspect system audit trail", permissions: ["activity.read"] },
  { key: "users", label: "User Management", description: "Create, edit & deactivate CRM users", permissions: ["users.create", "users.read", "users.update", "users.delete"], superAdminOnly: true },
  { key: "roles", label: "Roles & Permissions", description: "Manage CRM roles & permissions", permissions: ["roles.read", "roles.manage"], superAdminOnly: true },
  { key: "settings", label: "Settings", description: "Company profile & CRM settings", permissions: ["settings.read", "settings.manage"], superAdminOnly: true },
];

export const VALID_MODULE_KEYS = new Set(PERMISSION_MODULES.map((m) => m.key));

export function permissionsForModules(modules: string[]): PermissionKey[] {
  const keys = new Set<PermissionKey>();
  for (const modKey of modules) {
    const def = PERMISSION_MODULES.find((m) => m.key === modKey);
    if (!def) continue;
    for (const perm of def.permissions) {
      keys.add(perm);
    }
  }
  return [...keys];
}

export function modulesFromPermissions(permissions: string[]): string[] {
  const permSet = new Set(permissions);
  return PERMISSION_MODULES.filter((m) => m.permissions.some((p) => permSet.has(p))).map((m) => m.key);
}
