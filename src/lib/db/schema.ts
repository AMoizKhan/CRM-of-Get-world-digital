export type RelationSpec =
  | { kind: "belongsTo"; target: ModelKey; fk: string; targetField?: string }
  | { kind: "hasMany"; target: ModelKey; fk: string; localField?: string }
  | { kind: "hasOne"; target: ModelKey; fk: string; localField?: string };

export interface ModelSpec {
  table: string;
  pk: string[];
  autoId?: boolean;
  hasCreatedAt?: boolean;
  hasUpdatedAt?: boolean;
  columns: string[];
  decimalColumns?: string[];
  jsonColumns?: string[];
  defaults?: Record<string, unknown>;
  compoundKeys?: Record<string, string[]>;
  relations: Record<string, RelationSpec>;
}

export type ModelKey =
  | "user"
  | "role"
  | "permission"
  | "rolePermission"
  | "userSession"
  | "passwordResetToken"
  | "rateLimitEvent"
  | "client"
  | "lead"
  | "project"
  | "projectMember"
  | "projectMilestone"
  | "projectComment"
  | "task"
  | "taskComment"
  | "ticket"
  | "ticketComment"
  | "ticketEvent"
  | "invoice"
  | "invoiceItem"
  | "payment"
  | "paymentAudit"
  | "expense"
  | "document"
  | "calendarEvent"
  | "notification"
  | "activityLog"
  | "companySetting"
  | "numberSequence"
  | "outreachCampaign"
  | "outreachEnrollment"
  | "outreachLog";

export const MODELS: Record<ModelKey, ModelSpec> = {
  user: {
    table: "User",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    hasUpdatedAt: true,
    columns: [
      "id", "name", "email", "passwordHash", "savedPassword", "phone", "designation", "department",
      "joiningDate", "status", "roleId", "failedLoginAttempts", "lockedUntil",
      "lastLoginAt", "timezone", "notificationPrefs", "allowedModules",
      "mustChangePassword", "deletedAt", "createdAt", "updatedAt",
    ],
    jsonColumns: ["notificationPrefs", "allowedModules"],
    defaults: {
      status: "ACTIVE",
      failedLoginAttempts: 0,
      timezone: "Asia/Karachi",
      mustChangePassword: false,
    },
    relations: {
      role: { kind: "belongsTo", target: "role", fk: "roleId" },
      sessions: { kind: "hasMany", target: "userSession", fk: "userId" },
      resetTokens: { kind: "hasMany", target: "passwordResetToken", fk: "userId" },
      managedClients: { kind: "hasMany", target: "client", fk: "managerId" },
      assignedLeads: { kind: "hasMany", target: "lead", fk: "assignedUserId" },
      managedProjects: { kind: "hasMany", target: "project", fk: "managerId" },
      projectMemberships: { kind: "hasMany", target: "projectMember", fk: "userId" },
      createdMilestones: { kind: "hasMany", target: "projectMilestone", fk: "createdById" },
      assignedTasks: { kind: "hasMany", target: "task", fk: "assigneeId" },
      createdTasks: { kind: "hasMany", target: "task", fk: "createdById" },
      taskComments: { kind: "hasMany", target: "taskComment", fk: "userId" },
      assignedTickets: { kind: "hasMany", target: "ticket", fk: "assigneeId" },
      createdTickets: { kind: "hasMany", target: "ticket", fk: "createdById" },
      ticketComments: { kind: "hasMany", target: "ticketComment", fk: "userId" },
      ticketEvents: { kind: "hasMany", target: "ticketEvent", fk: "userId" },
      recordedPayments: { kind: "hasMany", target: "payment", fk: "recordedById" },
      paymentAudits: { kind: "hasMany", target: "paymentAudit", fk: "userId" },
      expenses: { kind: "hasMany", target: "expense", fk: "createdById" },
      documents: { kind: "hasMany", target: "document", fk: "uploadedById" },
      ownedEvents: { kind: "hasMany", target: "calendarEvent", fk: "ownerId" },
      createdEvents: { kind: "hasMany", target: "calendarEvent", fk: "createdById" },
      notifications: { kind: "hasMany", target: "notification", fk: "userId" },
      activityLogs: { kind: "hasMany", target: "activityLog", fk: "userId" },
      projectComments: { kind: "hasMany", target: "projectComment", fk: "userId" },
    },
  },
  role: {
    table: "Role",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    hasUpdatedAt: true,
    columns: ["id", "name", "description", "isSystem", "createdAt", "updatedAt"],
    defaults: { isSystem: false },
    relations: {
      users: { kind: "hasMany", target: "user", fk: "roleId" },
      permissions: { kind: "hasMany", target: "rolePermission", fk: "roleId" },
    },
  },
  permission: {
    table: "Permission",
    pk: ["id"],
    autoId: true,
    columns: ["id", "key", "description", "module"],
    relations: {
      roles: { kind: "hasMany", target: "rolePermission", fk: "permissionId" },
    },
  },
  rolePermission: {
    table: "RolePermission",
    pk: ["roleId", "permissionId"],
    columns: ["roleId", "permissionId"],
    compoundKeys: { roleId_permissionId: ["roleId", "permissionId"] },
    relations: {
      role: { kind: "belongsTo", target: "role", fk: "roleId" },
      permission: { kind: "belongsTo", target: "permission", fk: "permissionId" },
    },
  },
  userSession: {
    table: "UserSession",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    columns: ["id", "userId", "tokenHash", "expiresAt", "userAgent", "ipAddress", "createdAt"],
    relations: {
      user: { kind: "belongsTo", target: "user", fk: "userId" },
    },
  },
  passwordResetToken: {
    table: "PasswordResetToken",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    columns: ["id", "userId", "tokenHash", "expiresAt", "usedAt", "createdAt"],
    relations: {
      user: { kind: "belongsTo", target: "user", fk: "userId" },
    },
  },
  rateLimitEvent: {
    table: "RateLimitEvent",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    columns: ["id", "key", "createdAt"],
    relations: {},
  },
  client: {
    table: "Client",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    hasUpdatedAt: true,
    columns: [
      "id", "name", "companyName", "email", "phone", "altPhone", "website",
      "country", "city", "address", "type", "status", "managerId", "notes",
      "deletedAt", "createdAt", "updatedAt",
    ],
    defaults: { type: "COMPANY", status: "ACTIVE" },
    relations: {
      manager: { kind: "belongsTo", target: "user", fk: "managerId" },
      sourceLead: { kind: "hasOne", target: "lead", fk: "convertedClientId" },
      projects: { kind: "hasMany", target: "project", fk: "clientId" },
      tickets: { kind: "hasMany", target: "ticket", fk: "clientId" },
      invoices: { kind: "hasMany", target: "invoice", fk: "clientId" },
      payments: { kind: "hasMany", target: "payment", fk: "clientId" },
      documents: { kind: "hasMany", target: "document", fk: "clientId" },
      events: { kind: "hasMany", target: "calendarEvent", fk: "clientId" },
    },
  },
  lead: {
    table: "Lead",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    hasUpdatedAt: true,
    columns: [
      "id", "name", "company", "email", "phone", "source", "estimatedBudget",
      "interestedService", "assignedUserId", "nextFollowUp", "notes", "status",
      "convertedClientId", "convertedAt", "deletedAt", "createdAt", "updatedAt",
    ],
    decimalColumns: ["estimatedBudget"],
    defaults: { source: "OTHER", status: "NEW" },
    relations: {
      assignedUser: { kind: "belongsTo", target: "user", fk: "assignedUserId" },
      convertedClient: { kind: "belongsTo", target: "client", fk: "convertedClientId" },
    },
  },
  project: {
    table: "Project",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    hasUpdatedAt: true,
    columns: [
      "id", "name", "code", "clientId", "description", "startDate", "deadline",
      "estimatedBudget", "finalAmount", "managerId", "priority", "status",
      "archivedAt", "createdAt", "updatedAt",
    ],
    decimalColumns: ["estimatedBudget", "finalAmount"],
    defaults: { priority: "MEDIUM", status: "PLANNING" },
    relations: {
      client: { kind: "belongsTo", target: "client", fk: "clientId" },
      manager: { kind: "belongsTo", target: "user", fk: "managerId" },
      members: { kind: "hasMany", target: "projectMember", fk: "projectId" },
      milestones: { kind: "hasMany", target: "projectMilestone", fk: "projectId" },
      tasks: { kind: "hasMany", target: "task", fk: "projectId" },
      tickets: { kind: "hasMany", target: "ticket", fk: "projectId" },
      invoices: { kind: "hasMany", target: "invoice", fk: "projectId" },
      payments: { kind: "hasMany", target: "payment", fk: "projectId" },
      documents: { kind: "hasMany", target: "document", fk: "projectId" },
      comments: { kind: "hasMany", target: "projectComment", fk: "projectId" },
      events: { kind: "hasMany", target: "calendarEvent", fk: "projectId" },
    },
  },
  projectMember: {
    table: "ProjectMember",
    pk: ["projectId", "userId"],
    hasCreatedAt: true,
    columns: ["projectId", "userId", "projectRole", "createdAt"],
    defaults: { projectRole: "Member" },
    compoundKeys: { projectId_userId: ["projectId", "userId"] },
    relations: {
      project: { kind: "belongsTo", target: "project", fk: "projectId" },
      user: { kind: "belongsTo", target: "user", fk: "userId" },
    },
  },
  projectMilestone: {
    table: "ProjectMilestone",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    hasUpdatedAt: true,
    columns: [
      "id", "projectId", "title", "description", "dueDate", "completedAt",
      "createdById", "createdAt", "updatedAt",
    ],
    relations: {
      project: { kind: "belongsTo", target: "project", fk: "projectId" },
      createdBy: { kind: "belongsTo", target: "user", fk: "createdById" },
    },
  },
  projectComment: {
    table: "ProjectComment",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    columns: ["id", "projectId", "userId", "body", "createdAt"],
    relations: {
      project: { kind: "belongsTo", target: "project", fk: "projectId" },
      user: { kind: "belongsTo", target: "user", fk: "userId" },
    },
  },
  task: {
    table: "Task",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    hasUpdatedAt: true,
    columns: [
      "id", "title", "description", "projectId", "assigneeId", "createdById",
      "deadline", "priority", "status", "deletedAt", "createdAt", "updatedAt",
    ],
    defaults: { priority: "MEDIUM", status: "TODO" },
    relations: {
      project: { kind: "belongsTo", target: "project", fk: "projectId" },
      assignee: { kind: "belongsTo", target: "user", fk: "assigneeId" },
      createdBy: { kind: "belongsTo", target: "user", fk: "createdById" },
      comments: { kind: "hasMany", target: "taskComment", fk: "taskId" },
      documents: { kind: "hasMany", target: "document", fk: "taskId" },
    },
  },
  taskComment: {
    table: "TaskComment",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    columns: ["id", "taskId", "userId", "body", "createdAt"],
    relations: {
      task: { kind: "belongsTo", target: "task", fk: "taskId" },
      user: { kind: "belongsTo", target: "user", fk: "userId" },
    },
  },
  ticket: {
    table: "Ticket",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    hasUpdatedAt: true,
    columns: [
      "id", "number", "subject", "clientId", "projectId", "description",
      "priority", "status", "assigneeId", "createdById", "dueDate",
      "deletedAt", "createdAt", "updatedAt",
    ],
    defaults: { priority: "MEDIUM", status: "OPEN" },
    relations: {
      client: { kind: "belongsTo", target: "client", fk: "clientId" },
      project: { kind: "belongsTo", target: "project", fk: "projectId" },
      assignee: { kind: "belongsTo", target: "user", fk: "assigneeId" },
      createdBy: { kind: "belongsTo", target: "user", fk: "createdById" },
      comments: { kind: "hasMany", target: "ticketComment", fk: "ticketId" },
      events: { kind: "hasMany", target: "ticketEvent", fk: "ticketId" },
      documents: { kind: "hasMany", target: "document", fk: "ticketId" },
    },
  },
  ticketComment: {
    table: "TicketComment",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    columns: ["id", "ticketId", "userId", "body", "isInternal", "createdAt"],
    defaults: { isInternal: false },
    relations: {
      ticket: { kind: "belongsTo", target: "ticket", fk: "ticketId" },
      user: { kind: "belongsTo", target: "user", fk: "userId" },
    },
  },
  ticketEvent: {
    table: "TicketEvent",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    columns: ["id", "ticketId", "userId", "field", "oldValue", "newValue", "createdAt"],
    relations: {
      ticket: { kind: "belongsTo", target: "ticket", fk: "ticketId" },
      user: { kind: "belongsTo", target: "user", fk: "userId" },
    },
  },
  invoice: {
    table: "Invoice",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    hasUpdatedAt: true,
    columns: [
      "id", "number", "clientId", "projectId", "issueDate", "dueDate",
      "currency", "discount", "taxRate", "subtotal", "taxAmount", "total",
      "amountPaid", "balanceDue", "status", "notes", "createdAt", "updatedAt",
    ],
    decimalColumns: ["discount", "taxRate", "subtotal", "taxAmount", "total", "amountPaid", "balanceDue"],
    defaults: { currency: "USD", discount: "0", taxRate: "0", amountPaid: "0", status: "DRAFT" },
    relations: {
      client: { kind: "belongsTo", target: "client", fk: "clientId" },
      project: { kind: "belongsTo", target: "project", fk: "projectId" },
      items: { kind: "hasMany", target: "invoiceItem", fk: "invoiceId" },
      payments: { kind: "hasMany", target: "payment", fk: "invoiceId" },
    },
  },
  invoiceItem: {
    table: "InvoiceItem",
    pk: ["id"],
    autoId: true,
    columns: ["id", "invoiceId", "description", "quantity", "unitPrice", "amount", "position"],
    decimalColumns: ["quantity", "unitPrice", "amount"],
    defaults: { position: 0 },
    relations: {
      invoice: { kind: "belongsTo", target: "invoice", fk: "invoiceId" },
    },
  },
  payment: {
    table: "Payment",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    hasUpdatedAt: true,
    columns: [
      "id", "reference", "idempotencyKey", "clientId", "invoiceId", "projectId",
      "amount", "method", "status", "paidAt", "notes", "recordedById",
      "createdAt", "updatedAt",
    ],
    decimalColumns: ["amount"],
    defaults: { status: "COMPLETED" },
    relations: {
      client: { kind: "belongsTo", target: "client", fk: "clientId" },
      invoice: { kind: "belongsTo", target: "invoice", fk: "invoiceId" },
      project: { kind: "belongsTo", target: "project", fk: "projectId" },
      recordedBy: { kind: "belongsTo", target: "user", fk: "recordedById" },
      audits: { kind: "hasMany", target: "paymentAudit", fk: "paymentId" },
    },
  },
  paymentAudit: {
    table: "PaymentAudit",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    columns: ["id", "paymentId", "userId", "changes", "createdAt"],
    jsonColumns: ["changes"],
    relations: {
      payment: { kind: "belongsTo", target: "payment", fk: "paymentId" },
      user: { kind: "belongsTo", target: "user", fk: "userId" },
    },
  },
  expense: {
    table: "Expense",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    hasUpdatedAt: true,
    columns: [
      "id", "title", "category", "amount", "date", "method", "description",
      "createdById", "archivedAt", "createdAt", "updatedAt",
    ],
    decimalColumns: ["amount"],
    defaults: { method: "BANK_TRANSFER" },
    relations: {
      createdBy: { kind: "belongsTo", target: "user", fk: "createdById" },
      documents: { kind: "hasMany", target: "document", fk: "expenseId" },
    },
  },
  document: {
    table: "Document",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    columns: [
      "id", "originalName", "storedName", "mimeType", "size", "category",
      "clientId", "projectId", "taskId", "ticketId", "expenseId",
      "uploadedById", "deletedAt", "createdAt",
    ],
    defaults: { category: "OTHER" },
    relations: {
      client: { kind: "belongsTo", target: "client", fk: "clientId" },
      project: { kind: "belongsTo", target: "project", fk: "projectId" },
      task: { kind: "belongsTo", target: "task", fk: "taskId" },
      ticket: { kind: "belongsTo", target: "ticket", fk: "ticketId" },
      expense: { kind: "belongsTo", target: "expense", fk: "expenseId" },
      uploadedBy: { kind: "belongsTo", target: "user", fk: "uploadedById" },
    },
  },
  calendarEvent: {
    table: "CalendarEvent",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    hasUpdatedAt: true,
    columns: [
      "id", "title", "description", "startAt", "endAt", "type",
      "clientId", "projectId", "ownerId", "createdById", "createdAt", "updatedAt",
    ],
    defaults: { type: "MEETING" },
    relations: {
      client: { kind: "belongsTo", target: "client", fk: "clientId" },
      project: { kind: "belongsTo", target: "project", fk: "projectId" },
      owner: { kind: "belongsTo", target: "user", fk: "ownerId" },
      createdBy: { kind: "belongsTo", target: "user", fk: "createdById" },
    },
  },
  notification: {
    table: "Notification",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    columns: ["id", "userId", "type", "title", "body", "link", "dedupeKey", "readAt", "createdAt"],
    compoundKeys: { userId_dedupeKey: ["userId", "dedupeKey"] },
    relations: {
      user: { kind: "belongsTo", target: "user", fk: "userId" },
    },
  },
  activityLog: {
    table: "ActivityLog",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    columns: ["id", "userId", "action", "entityType", "entityId", "metadata", "requestId", "ipAddress", "createdAt"],
    jsonColumns: ["metadata"],
    relations: {
      user: { kind: "belongsTo", target: "user", fk: "userId" },
    },
  },
  companySetting: {
    table: "CompanySetting",
    pk: ["id"],
    hasUpdatedAt: true,
    columns: [
      "id", "companyName", "website", "email", "phone", "address",
      "logoStoredName", "invoicePrefix", "currency", "timezone",
      "taxRate", "invoiceNotes", "updatedAt",
    ],
    decimalColumns: ["taxRate"],
    defaults: {
      id: "default",
      companyName: "GetWorld Digital",
      website: "https://www.getworlddigital.com",
      email: "info@getworlddigital.com",
      phone: "+1 713 659 9748",
      address: "30 N Gould St, Sheridan, WY 82801, USA",
      invoicePrefix: "GWD",
      currency: "USD",
      timezone: "Asia/Karachi",
      taxRate: "0",
    },
    relations: {},
  },
  numberSequence: {
    table: "NumberSequence",
    pk: ["key"],
    columns: ["key", "value"],
    defaults: { value: 0 },
    relations: {},
  },
  outreachCampaign: {
    table: "OutreachCampaign",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    hasUpdatedAt: true,
    columns: [
      "id", "type", "name", "enabled", "paused", "subjectTemplate", "bodyTemplate",
      "sendTime", "timezone", "dailyLimit", "followUpDelayDays",
      "followUp2DelayDays", "followUp3DelayDays",
      "followUp2Subject", "followUp2Body", "followUp3Subject", "followUp3Body",
      "lastRunAt", "createdAt", "updatedAt",
    ],
    defaults: {
      enabled: false,
      paused: false,
      sendTime: "09:00",
      timezone: "Asia/Karachi",
      dailyLimit: 50,
      followUpDelayDays: 3,
      followUp2DelayDays: 5,
      followUp3DelayDays: 7,
    },
    relations: {},
  },
  outreachEnrollment: {
    table: "OutreachEnrollment",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    hasUpdatedAt: true,
    columns: [
      "id", "clientId", "leadId", "eligible", "optedOut", "optedOutAt", "replied", "repliedAt",
      "dailyStatus", "dailySentAt", "deliveryStatus", "followUpStep", "retryCount", "lastAttemptAt",
      "followUpDueAt", "followUpStatus", "followUpSentAt",
      "customFollowUpSubject", "customFollowUpBody", "lastError", "notes",
      "createdAt", "updatedAt",
    ],
    defaults: {
      eligible: true,
      optedOut: false,
      replied: false,
      dailyStatus: "PENDING",
      deliveryStatus: "PENDING",
      followUpStep: 0,
      retryCount: 0,
      followUpStatus: "NOT_SCHEDULED",
    },
    relations: {
      client: { kind: "belongsTo", target: "client", fk: "clientId" },
      lead: { kind: "belongsTo", target: "lead", fk: "leadId" },
      logs: { kind: "hasMany", target: "outreachLog", fk: "enrollmentId" },
    },
  },
  outreachLog: {
    table: "OutreachLog",
    pk: ["id"],
    autoId: true,
    hasCreatedAt: true,
    columns: [
      "id", "enrollmentId", "clientId", "leadId", "recipientEmail", "recipientName",
      "campaignType", "followUpStep", "subject", "body", "status", "dedupeKey",
      "messageId", "smtpResponse", "error", "sentAt", "createdAt",
    ],
    relations: {
      enrollment: { kind: "belongsTo", target: "outreachEnrollment", fk: "enrollmentId" },
      client: { kind: "belongsTo", target: "client", fk: "clientId" },
      lead: { kind: "belongsTo", target: "lead", fk: "leadId" },
    },
  },
};
