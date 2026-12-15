import { z } from "zod";
import { dateField, emailField, idSchema, moneyField, optionalDate, optionalEmail, optionalId, optionalMoney } from "./common";

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, "Enter your password.").max(200),
  next: z.string().optional(),
});

export const forgotSchema = z.object({
  email: emailField,
});

export const resetSchema = z.object({
  token: z.string().min(20),
  password: z.string().min(4, "Use at least 4 characters.").max(200),
});

export const clientSchema = z.object({
  name: z.string().trim().min(2, "Enter the client name.").max(160),
  companyName: z.string().trim().max(160).optional().or(z.literal("")),
  email: optionalEmail,
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  altPhone: z.string().trim().max(40).optional().or(z.literal("")),
  website: z.string().trim().max(200).optional().or(z.literal("")),
  country: z.string().trim().max(80).optional().or(z.literal("")),
  city: z.string().trim().max(80).optional().or(z.literal("")),
  address: z.string().trim().max(400).optional().or(z.literal("")),
  type: z.enum(["INDIVIDUAL", "COMPANY"]),
  status: z.enum(["ACTIVE", "INACTIVE", "PROSPECT", "ARCHIVED"]),
  managerId: optionalId,
  notes: z.string().trim().max(5000).optional().or(z.literal("")),
});

export const leadSchema = z.object({
  name: z.string().trim().min(2).max(160),
  company: z.string().trim().max(160).optional().or(z.literal("")),
  email: optionalEmail,
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  source: z.enum(["WEBSITE", "REFERRAL", "SOCIAL", "EMAIL", "PHONE", "ADVERTISEMENT", "OTHER"]),
  estimatedBudget: optionalMoney,
  interestedService: z.string().trim().max(160).optional().or(z.literal("")),
  assignedUserId: optionalId,
  nextFollowUp: optionalDate,
  notes: z.string().trim().max(5000).optional().or(z.literal("")),
  status: z.enum(["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL_SENT", "NEGOTIATION", "WON", "LOST"]),
});

export const projectSchema = z.object({
  name: z.string().trim().min(2).max(180),
  code: z.string().trim().max(40).optional().or(z.literal("")),
  clientId: idSchema,
  description: z.string().trim().max(8000).optional().or(z.literal("")),
  startDate: optionalDate,
  deadline: optionalDate,
  estimatedBudget: optionalMoney,
  finalAmount: optionalMoney,
  managerId: optionalId,
  memberIds: z.array(z.string()).default([]),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]),
  status: z.enum(["PLANNING", "NOT_STARTED", "IN_PROGRESS", "ON_HOLD", "REVIEW", "COMPLETED", "CANCELLED"]),
});

export const milestoneSchema = z.object({
  projectId: idSchema,
  title: z.string().trim().min(2).max(180),
  description: z.string().trim().max(2000).optional().or(z.literal("")),
  dueDate: optionalDate,
});

export const projectCommentSchema = z.object({
  projectId: idSchema,
  body: z.string().trim().min(1).max(4000),
});

export const taskSchema = z.object({
  title: z.string().trim().min(2).max(180),
  description: z.string().trim().max(8000).optional().or(z.literal("")),
  projectId: optionalId,
  assigneeId: optionalId,
  deadline: optionalDate,
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]),
  status: z.enum(["TODO", "IN_PROGRESS", "IN_REVIEW", "COMPLETED", "CANCELLED"]),
});

export const commentSchema = z.object({
  body: z.string().trim().min(1).max(4000),
});

export const ticketSchema = z.object({
  subject: z.string().trim().min(3).max(180),
  clientId: optionalId,
  projectId: optionalId,
  description: z.string().trim().min(2).max(8000),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]),
  status: z.enum(["OPEN", "IN_PROGRESS", "WAITING_FOR_RESPONSE", "RESOLVED", "CLOSED"]),
  assigneeId: optionalId,
  dueDate: optionalDate,
});

export const ticketCommentSchema = z.object({
  ticketId: idSchema,
  body: z.string().trim().min(1).max(4000),
  isInternal: z.boolean().default(false),
});

export const invoiceItemSchema = z.object({
  description: z.string().trim().min(1).max(300),
  quantity: moneyField,
  unitPrice: moneyField,
});

export const invoiceSchema = z.object({
  clientId: idSchema,
  projectId: optionalId,
  issueDate: dateField,
  dueDate: dateField,
  discount: optionalMoney,
  taxRate: optionalMoney,
  notes: z.string().trim().max(4000).optional().or(z.literal("")),
  status: z.enum(["DRAFT", "SENT", "CANCELLED"]).default("DRAFT"),
  items: z.array(invoiceItemSchema).min(1, "Add at least one line item."),
});

export const paymentSchema = z.object({
  idempotencyKey: z.string().uuid(),
  clientId: idSchema,
  invoiceId: optionalId,
  projectId: optionalId,
  amount: moneyField,
  method: z.enum(["BANK_TRANSFER", "CASH", "CARD", "PAYPAL", "STRIPE", "OTHER"]),
  status: z.enum(["PENDING", "COMPLETED", "FAILED", "REFUNDED"]),
  paidAt: dateField,
  notes: z.string().trim().max(2000).optional().or(z.literal("")),
});

export const expenseSchema = z.object({
  title: z.string().trim().min(2).max(180),
  category: z.enum(["SOFTWARE", "HOSTING", "MARKETING", "SALARIES", "OFFICE", "HARDWARE", "OTHER"]),
  amount: moneyField,
  date: dateField,
  method: z.enum(["BANK_TRANSFER", "CASH", "CARD", "PAYPAL", "STRIPE", "OTHER"]),
  description: z.string().trim().max(4000).optional().or(z.literal("")),
});

export const userSchema = z.object({
  name: z.string().trim().min(2).max(160),
  email: emailField,
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  designation: z.string().trim().max(120).optional().or(z.literal("")),
  department: z.string().trim().max(120).optional().or(z.literal("")),
  joiningDate: optionalDate,
  roleId: idSchema,
  status: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED"]),
  passwordMode: z.enum(["manual", "invite"]).optional(),
  password: z.string().max(200).optional().or(z.literal("")),
  allowedModules: z.array(z.string()).optional(),
});

export const eventSchema = z.object({
  title: z.string().trim().min(2).max(180),
  description: z.string().trim().max(4000).optional().or(z.literal("")),
  startAt: z.string().trim().min(1),
  endAt: z.string().trim().min(1),
  type: z.enum(["MEETING", "REMINDER", "OTHER"]),
  clientId: optionalId,
  projectId: optionalId,
  ownerId: optionalId,
});

export const companySchema = z.object({
  companyName: z.string().trim().min(2).max(160),
  website: z.string().trim().max(200).optional().or(z.literal("")),
  email: emailField,
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  address: z.string().trim().max(400).optional().or(z.literal("")),
  invoicePrefix: z.string().trim().min(2).max(12).regex(/^[A-Z0-9]+$/, "Use letters and numbers only."),
  currency: z.string().trim().length(3),
  timezone: z.string().trim().min(2).max(80),
  taxRate: optionalMoney,
  invoiceNotes: z.string().trim().max(2000).optional().or(z.literal("")),
});

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(4, "Use at least 4 characters.").max(200),
});

export const preferenceSchema = z.object({
  timezone: z.string().trim().min(2).max(80),
  prefs: z.record(z.string(), z.boolean()),
});

export type ClientInput = z.infer<typeof clientSchema>;
export type LeadInput = z.infer<typeof leadSchema>;
export type ProjectInput = z.infer<typeof projectSchema>;
export type MilestoneInput = z.infer<typeof milestoneSchema>;
export type ProjectCommentInput = z.infer<typeof projectCommentSchema>;
export type TaskInput = z.infer<typeof taskSchema>;
export type TicketInput = z.infer<typeof ticketSchema>;
export type InvoiceInput = z.infer<typeof invoiceSchema>;
export type PaymentInput = z.infer<typeof paymentSchema>;
export type ExpenseInput = z.infer<typeof expenseSchema>;
export type UserInput = z.infer<typeof userSchema>;
export type EventInput = z.infer<typeof eventSchema>;
