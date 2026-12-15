import type Decimal from "decimal.js";

export type UserStatus = "ACTIVE" | "INACTIVE" | "SUSPENDED";
export type ClientType = "INDIVIDUAL" | "COMPANY";
export type ClientStatus = "ACTIVE" | "INACTIVE" | "PROSPECT" | "ARCHIVED";
export type LeadStatus = "NEW" | "CONTACTED" | "QUALIFIED" | "PROPOSAL_SENT" | "NEGOTIATION" | "WON" | "LOST";
export type LeadSource = "WEBSITE" | "REFERRAL" | "SOCIAL" | "EMAIL" | "PHONE" | "ADVERTISEMENT" | "OTHER";
export type ProjectStatus = "PLANNING" | "NOT_STARTED" | "IN_PROGRESS" | "ON_HOLD" | "REVIEW" | "COMPLETED" | "CANCELLED";
export type Priority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type TaskStatus = "TODO" | "IN_PROGRESS" | "IN_REVIEW" | "COMPLETED" | "CANCELLED";
export type TicketStatus = "OPEN" | "IN_PROGRESS" | "WAITING_FOR_RESPONSE" | "RESOLVED" | "CLOSED";
export type InvoiceStatus = "DRAFT" | "SENT" | "PARTIALLY_PAID" | "PAID" | "OVERDUE" | "CANCELLED";
export type PaymentMethod = "BANK_TRANSFER" | "CASH" | "CARD" | "PAYPAL" | "STRIPE" | "OTHER";
export type PaymentStatus = "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED";
export type ExpenseCategory = "SOFTWARE" | "HOSTING" | "MARKETING" | "SALARIES" | "OFFICE" | "HARDWARE" | "OTHER";
export type DocumentCategory = "CONTRACT" | "PROPOSAL" | "INVOICE" | "RECEIPT" | "BRIEF" | "IDENTITY" | "OTHER";
export type CalendarEventType = "MEETING" | "REMINDER" | "OTHER";
export type NotificationType =
  | "NEW_TICKET"
  | "TICKET_ASSIGNMENT"
  | "TASK_ASSIGNMENT"
  | "PROJECT_ASSIGNMENT"
  | "UPCOMING_DEADLINE"
  | "OVERDUE_TASK"
  | "PAYMENT_RECEIVED"
  | "INVOICE_DUE"
  | "NEW_CLIENT"
  | "GENERAL";

export const JSON_NULL = Symbol.for("gwd.db.JsonNull");
export type JsonNullValue = typeof JSON_NULL;

export type InputJsonValue =
  | string
  | number
  | boolean
  | { [key: string]: InputJsonValue | null | undefined }
  | InputJsonValue[];

export type DecimalValue = Decimal;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type WhereInput = Record<string, any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SelectInput = Record<string, any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type IncludeInput = Record<string, any>;
export type OrderByInput = Record<string, "asc" | "desc"> | Array<Record<string, "asc" | "desc">>;

export interface PermissionRow {
  id: string;
  key: string;
  description: string;
  module: string;
}

export interface RolePermissionRow {
  roleId: string;
  permissionId: string;
  role: RoleRow;
  permission: PermissionRow;
}

export interface RoleRow {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  createdAt: Date;
  updatedAt: Date;
  users: UserRow[];
  permissions: RolePermissionRow[];
  _count: { users: number; permissions: number };
}

export interface UserRow {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  savedPassword: string | null;
  phone: string | null;
  designation: string | null;
  department: string | null;
  joiningDate: Date | null;
  status: UserStatus;
  roleId: string;
  role: RoleRow;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  timezone: string;
  notificationPrefs: unknown;
  allowedModules: unknown;
  mustChangePassword: boolean;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  projectMemberships: ProjectMemberRow[];
  assignedTasks: TaskRow[];
}

export interface UserSessionRow {
  id: string;
  userId: string;
  user: UserRow;
  tokenHash: string;
  expiresAt: Date;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: Date;
}

export interface PasswordResetTokenRow {
  id: string;
  userId: string;
  user: UserRow;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

export interface RateLimitEventRow {
  id: string;
  key: string;
  createdAt: Date;
}

export interface ClientRow {
  id: string;
  name: string;
  companyName: string | null;
  email: string | null;
  phone: string | null;
  altPhone: string | null;
  website: string | null;
  country: string | null;
  city: string | null;
  address: string | null;
  type: ClientType;
  status: ClientStatus;
  managerId: string | null;
  manager: UserRow | null;
  notes: string | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  sourceLead: LeadRow | null;
  projects: ProjectRow[];
  tickets: TicketRow[];
  invoices: InvoiceRow[];
  payments: PaymentRow[];
  documents: DocumentRow[];
  events: CalendarEventRow[];
}

export interface LeadRow {
  id: string;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  source: LeadSource;
  estimatedBudget: DecimalValue | null;
  interestedService: string | null;
  assignedUserId: string | null;
  assignedUser: UserRow | null;
  nextFollowUp: Date | null;
  notes: string | null;
  status: LeadStatus;
  convertedClientId: string | null;
  convertedClient: ClientRow | null;
  convertedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectMemberRow {
  projectId: string;
  userId: string;
  projectRole: string;
  project: ProjectRow;
  user: UserRow;
  createdAt: Date;
}

export interface ProjectMilestoneRow {
  id: string;
  projectId: string;
  project: ProjectRow;
  title: string;
  description: string | null;
  dueDate: Date | null;
  completedAt: Date | null;
  createdById: string | null;
  createdBy: UserRow | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectCommentRow {
  id: string;
  projectId: string;
  project: ProjectRow;
  userId: string;
  user: UserRow;
  body: string;
  createdAt: Date;
}

export interface ProjectRow {
  id: string;
  name: string;
  code: string;
  clientId: string;
  client: ClientRow;
  description: string | null;
  startDate: Date | null;
  deadline: Date | null;
  estimatedBudget: DecimalValue | null;
  finalAmount: DecimalValue | null;
  managerId: string | null;
  manager: UserRow | null;
  priority: Priority;
  status: ProjectStatus;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  members: ProjectMemberRow[];
  milestones: ProjectMilestoneRow[];
  tasks: TaskRow[];
  tickets: TicketRow[];
  invoices: InvoiceRow[];
  payments: PaymentRow[];
  documents: DocumentRow[];
  comments: ProjectCommentRow[];
  events: CalendarEventRow[];
}

export interface TaskCommentRow {
  id: string;
  taskId: string;
  task: TaskRow;
  userId: string;
  user: UserRow;
  body: string;
  createdAt: Date;
}

export interface TaskRow {
  id: string;
  title: string;
  description: string | null;
  projectId: string | null;
  project: ProjectRow | null;
  assigneeId: string | null;
  assignee: UserRow | null;
  createdById: string;
  createdBy: UserRow;
  deadline: Date | null;
  priority: Priority;
  status: TaskStatus;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  comments: TaskCommentRow[];
  documents: DocumentRow[];
}

export interface TicketCommentRow {
  id: string;
  ticketId: string;
  ticket: TicketRow;
  userId: string;
  user: UserRow;
  body: string;
  isInternal: boolean;
  createdAt: Date;
}

export interface TicketEventRow {
  id: string;
  ticketId: string;
  ticket: TicketRow;
  userId: string | null;
  user: UserRow | null;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  createdAt: Date;
}

export interface TicketRow {
  id: string;
  number: string;
  subject: string;
  clientId: string | null;
  client: ClientRow | null;
  projectId: string | null;
  project: ProjectRow | null;
  description: string;
  priority: Priority;
  status: TicketStatus;
  assigneeId: string | null;
  assignee: UserRow | null;
  createdById: string;
  createdBy: UserRow;
  dueDate: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  comments: TicketCommentRow[];
  events: TicketEventRow[];
  documents: DocumentRow[];
}

export interface InvoiceItemRow {
  id: string;
  invoiceId: string;
  invoice: InvoiceRow;
  description: string;
  quantity: DecimalValue;
  unitPrice: DecimalValue;
  amount: DecimalValue;
  position: number;
}

export interface InvoiceRow {
  id: string;
  number: string;
  clientId: string;
  client: ClientRow;
  projectId: string | null;
  project: ProjectRow | null;
  issueDate: Date;
  dueDate: Date;
  currency: string;
  discount: DecimalValue;
  taxRate: DecimalValue;
  subtotal: DecimalValue;
  taxAmount: DecimalValue;
  total: DecimalValue;
  amountPaid: DecimalValue;
  balanceDue: DecimalValue;
  status: InvoiceStatus;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  items: InvoiceItemRow[];
  payments: PaymentRow[];
}

export interface PaymentAuditRow {
  id: string;
  paymentId: string;
  payment: PaymentRow;
  userId: string;
  user: UserRow;
  changes: unknown;
  createdAt: Date;
}

export interface PaymentRow {
  id: string;
  reference: string;
  idempotencyKey: string;
  clientId: string;
  client: ClientRow;
  invoiceId: string | null;
  invoice: InvoiceRow | null;
  projectId: string | null;
  project: ProjectRow | null;
  amount: DecimalValue;
  method: PaymentMethod;
  status: PaymentStatus;
  paidAt: Date;
  notes: string | null;
  recordedById: string;
  recordedBy: UserRow;
  createdAt: Date;
  updatedAt: Date;
  audits: PaymentAuditRow[];
}

export interface ExpenseRow {
  id: string;
  title: string;
  category: ExpenseCategory;
  amount: DecimalValue;
  date: Date;
  method: PaymentMethod;
  description: string | null;
  createdById: string;
  createdBy: UserRow;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  documents: DocumentRow[];
}

export interface DocumentRow {
  id: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  size: number;
  category: DocumentCategory;
  clientId: string | null;
  client: ClientRow | null;
  projectId: string | null;
  project: ProjectRow | null;
  taskId: string | null;
  task: TaskRow | null;
  ticketId: string | null;
  ticket: TicketRow | null;
  expenseId: string | null;
  expense: ExpenseRow | null;
  uploadedById: string;
  uploadedBy: UserRow;
  deletedAt: Date | null;
  createdAt: Date;
}

export interface CalendarEventRow {
  id: string;
  title: string;
  description: string | null;
  startAt: Date;
  endAt: Date;
  type: CalendarEventType;
  clientId: string | null;
  client: ClientRow | null;
  projectId: string | null;
  project: ProjectRow | null;
  ownerId: string | null;
  owner: UserRow | null;
  createdById: string;
  createdBy: UserRow;
  createdAt: Date;
  updatedAt: Date;
}

export interface NotificationRow {
  id: string;
  userId: string;
  user: UserRow;
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  dedupeKey: string | null;
  readAt: Date | null;
  createdAt: Date;
}

export interface ActivityLogRow {
  id: string;
  userId: string | null;
  user: UserRow | null;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: unknown;
  requestId: string | null;
  ipAddress: string | null;
  createdAt: Date;
}

export interface CompanySettingRow {
  id: string;
  companyName: string;
  website: string;
  email: string;
  phone: string | null;
  address: string | null;
  logoStoredName: string | null;
  invoicePrefix: string;
  currency: string;
  timezone: string;
  taxRate: DecimalValue;
  invoiceNotes: string | null;
  updatedAt: Date;
}

export interface NumberSequenceRow {
  key: string;
  value: number;
}

export type OutreachCampaignType = "DAILY" | "FOLLOWUP";
export type OutreachDailyStatus = "PENDING" | "SENT" | "SKIPPED" | "OPTED_OUT" | "FAILED";
export type OutreachFollowUpStatus =
  | "NOT_SCHEDULED"
  | "SCHEDULED"
  | "SENT"
  | "STOPPED_REPLIED"
  | "STOPPED_OPTED_OUT"
  | "SKIPPED";
export type OutreachDeliveryStatus =
  | "PENDING"
  | "PROCESSING"
  | "SMTP_ACCEPTED"
  | "DELIVERED"
  | "FAILED"
  | "REPLIED"
  | "UNSUBSCRIBED";
export type OutreachLogStatus = "SMTP_ACCEPTED" | "DELIVERED" | "SENT" | "FAILED" | "SKIPPED" | "DRY_RUN";

export interface OutreachCampaignRow {
  id: string;
  type: OutreachCampaignType;
  name: string;
  enabled: boolean;
  paused: boolean;
  subjectTemplate: string;
  bodyTemplate: string;
  sendTime: string;
  timezone: string;
  dailyLimit: number;
  followUpDelayDays: number;
  followUp2DelayDays: number;
  followUp3DelayDays: number;
  followUp2Subject: string | null;
  followUp2Body: string | null;
  followUp3Subject: string | null;
  followUp3Body: string | null;
  lastRunAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface OutreachEnrollmentRow {
  id: string;
  clientId: string | null;
  client: ClientRow | null;
  leadId: string | null;
  lead: LeadRow | null;
  eligible: boolean;
  optedOut: boolean;
  optedOutAt: Date | null;
  replied: boolean;
  repliedAt: Date | null;
  dailyStatus: OutreachDailyStatus;
  dailySentAt: Date | null;
  deliveryStatus: OutreachDeliveryStatus;
  followUpStep: number;
  retryCount: number;
  lastAttemptAt: Date | null;
  followUpDueAt: Date | null;
  followUpStatus: OutreachFollowUpStatus;
  followUpSentAt: Date | null;
  customFollowUpSubject: string | null;
  customFollowUpBody: string | null;
  lastError: string | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  logs: OutreachLogRow[];
}

export interface OutreachLogRow {
  id: string;
  enrollmentId: string | null;
  enrollment: OutreachEnrollmentRow | null;
  clientId: string | null;
  client: ClientRow | null;
  leadId: string | null;
  lead: LeadRow | null;
  recipientEmail: string;
  recipientName: string;
  campaignType: "DAILY" | "FOLLOWUP" | "TEST";
  followUpStep: number | null;
  subject: string;
  body: string;
  status: OutreachLogStatus;
  dedupeKey: string | null;
  messageId: string | null;
  smtpResponse: string | null;
  error: string | null;
  sentAt: Date;
  createdAt: Date;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface ModelDelegate<TRow = Record<string, any>> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  findMany(args?: Record<string, any>): Promise<TRow[]>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  findFirst(args?: Record<string, any>): Promise<TRow | null>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  findUnique(args: Record<string, any>): Promise<TRow | null>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  findUniqueOrThrow(args: Record<string, any>): Promise<TRow>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  create(args: Record<string, any>): Promise<TRow>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  createMany(args: Record<string, any>): Promise<{ count: number }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  update(args: Record<string, any>): Promise<TRow>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  updateMany(args: Record<string, any>): Promise<{ count: number }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  upsert(args: Record<string, any>): Promise<TRow>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete(args: Record<string, any>): Promise<TRow>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  deleteMany(args?: Record<string, any>): Promise<{ count: number }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  count(args?: Record<string, any>): Promise<number>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  groupBy(args: Record<string, any>): Promise<Array<TRow & { _count: { _all: number } }>>;
}

export interface DbClient {
  user: ModelDelegate<UserRow>;
  role: ModelDelegate<RoleRow>;
  permission: ModelDelegate<PermissionRow>;
  rolePermission: ModelDelegate<RolePermissionRow>;
  userSession: ModelDelegate<UserSessionRow>;
  passwordResetToken: ModelDelegate<PasswordResetTokenRow>;
  rateLimitEvent: ModelDelegate<RateLimitEventRow>;
  client: ModelDelegate<ClientRow>;
  lead: ModelDelegate<LeadRow>;
  project: ModelDelegate<ProjectRow>;
  projectMember: ModelDelegate<ProjectMemberRow>;
  projectMilestone: ModelDelegate<ProjectMilestoneRow>;
  projectComment: ModelDelegate<ProjectCommentRow>;
  task: ModelDelegate<TaskRow>;
  taskComment: ModelDelegate<TaskCommentRow>;
  ticket: ModelDelegate<TicketRow>;
  ticketComment: ModelDelegate<TicketCommentRow>;
  ticketEvent: ModelDelegate<TicketEventRow>;
  invoice: ModelDelegate<InvoiceRow>;
  invoiceItem: ModelDelegate<InvoiceItemRow>;
  payment: ModelDelegate<PaymentRow>;
  paymentAudit: ModelDelegate<PaymentAuditRow>;
  expense: ModelDelegate<ExpenseRow>;
  document: ModelDelegate<DocumentRow>;
  calendarEvent: ModelDelegate<CalendarEventRow>;
  notification: ModelDelegate<NotificationRow>;
  activityLog: ModelDelegate<ActivityLogRow>;
  companySetting: ModelDelegate<CompanySettingRow>;
  numberSequence: ModelDelegate<NumberSequenceRow>;
  outreachCampaign: ModelDelegate<OutreachCampaignRow>;
  outreachEnrollment: ModelDelegate<OutreachEnrollmentRow>;
  outreachLog: ModelDelegate<OutreachLogRow>;
  $queryRaw<T = unknown>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T>;
  $transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T>;
  $disconnect(): Promise<void>;
}

// eslint-disable-next-line @typescript-eslint/no-namespace
export namespace Db {
  export type InputJsonValue =
    | string
    | number
    | boolean
    | { [key: string]: InputJsonValue | null | undefined }
    | InputJsonValue[];
  export type TransactionClient = DbClient;
  export type UserWhereInput = WhereInput;
  export type UserSelect = SelectInput;
  export type ClientWhereInput = WhereInput;
  export type LeadWhereInput = WhereInput;
  export type ProjectWhereInput = WhereInput;
  export type ProjectInclude = IncludeInput;
  export type TaskWhereInput = WhereInput;
  export type TicketWhereInput = WhereInput;
  export type InvoiceWhereInput = WhereInput;
  export type PaymentWhereInput = WhereInput;
  export type PaymentSelect = SelectInput;
  export type ExpenseWhereInput = WhereInput;
  export type DocumentWhereInput = WhereInput;
  export type ActivityLogWhereInput = WhereInput;
}

export const DbJson = {
  JsonNull: JSON_NULL,
} as const;
