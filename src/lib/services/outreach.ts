import "server-only";
import { db } from "@/lib/db";
import type {
  ClientRow,
  LeadRow,
  OutreachCampaignRow,
  OutreachCampaignType,
  OutreachDailyStatus,
  OutreachDeliveryStatus,
  OutreachEnrollmentRow,
  OutreachFollowUpStatus,
} from "@/lib/db/types";
import { logActivity } from "@/lib/activity";
import {
  BRAND_LOGO_CID,
  getEmailAccountStatus,
  loadBrandLogoAttachment,
  sendMail,
  verifySmtpConnection,
} from "@/lib/email";
import { syncOutreachToSheet } from "@/lib/google-sheets";
import {
  DEFAULT_DAILY_BODY,
  DEFAULT_DAILY_SUBJECT,
  DEFAULT_EMAIL_BRANDING,
  DEFAULT_FOLLOWUP_2_BODY,
  DEFAULT_FOLLOWUP_2_SUBJECT,
  DEFAULT_FOLLOWUP_3_BODY,
  DEFAULT_FOLLOWUP_3_SUBJECT,
  DEFAULT_FOLLOWUP_BODY,
  DEFAULT_FOLLOWUP_SUBJECT,
  buildOutreachHtml,
  buildOutreachPlainText,
  buildUnsubscribeUrl,
  renderOutreachTemplate,
  type EmailBrandSignature,
} from "@/lib/outreach/template";
import {
  addLocalCampaignDays,
  computeNextScheduledRun,
  getStartOfLocalDayUtc,
  isAtOrPastDailySendTime,
  isValidTimeZone,
  validateOutreachEmail,
} from "@/lib/outreach/validation";
import { can, canAny } from "@/lib/permissions/access";
import type { CurrentUser } from "@/types/auth";

export type MailSenderFn = typeof sendMail;
export type OutreachTarget = { kind: "client" | "lead"; id: string };
export type AutomationStatus = "ACTIVE" | "PAUSED" | "DISABLED";

const MAX_SEND_RETRIES = 3;
const REAL_SMTP_DELAY_MS = 350;
const STALE_PROCESSING_MS = 10 * 60 * 1000;
const DEFAULT_OUTREACH_TIMEZONE = "America/New_York";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function ensureDefaultOutreachCampaigns(): Promise<{
  daily: OutreachCampaignRow;
  followup: OutreachCampaignRow;
}> {
  const [daily, followup] = await Promise.all([
    db.outreachCampaign.upsert({
      where: { type: "DAILY" },
      update: {},
      create: {
        type: "DAILY",
        name: "Scheduled Daily Outreach",
        enabled: false,
        paused: false,
        subjectTemplate: DEFAULT_DAILY_SUBJECT,
        bodyTemplate: DEFAULT_DAILY_BODY,
        sendTime: "09:00",
        timezone: DEFAULT_OUTREACH_TIMEZONE,
        dailyLimit: 50,
        followUpDelayDays: 3,
        followUp2DelayDays: 5,
        followUp3DelayDays: 7,
      },
    }),
    db.outreachCampaign.upsert({
      where: { type: "FOLLOWUP" },
      update: {},
      create: {
        type: "FOLLOWUP",
        name: "3-Stage Follow-Up Sequence",
        enabled: false,
        paused: false,
        subjectTemplate: DEFAULT_FOLLOWUP_SUBJECT,
        bodyTemplate: DEFAULT_FOLLOWUP_BODY,
        sendTime: "09:00",
        timezone: DEFAULT_OUTREACH_TIMEZONE,
        dailyLimit: 50,
        followUpDelayDays: 3,
        followUp2DelayDays: 5,
        followUp3DelayDays: 7,
        followUp2Subject: DEFAULT_FOLLOWUP_2_SUBJECT,
        followUp2Body: DEFAULT_FOLLOWUP_2_BODY,
        followUp3Subject: DEFAULT_FOLLOWUP_3_SUBJECT,
        followUp3Body: DEFAULT_FOLLOWUP_3_BODY,
      },
    }),
  ]);
  return { daily, followup };
}

async function loadEmailBranding(): Promise<EmailBrandSignature> {
  const company = await db.companySetting.findUnique({
    where: { id: "default" },
    select: { companyName: true, email: true, phone: true, website: true, address: true },
  });
  return {
    companyName: company?.companyName?.trim() || DEFAULT_EMAIL_BRANDING.companyName,
    email: company?.email?.trim() || DEFAULT_EMAIL_BRANDING.email,
    phone: company?.phone?.trim() || DEFAULT_EMAIL_BRANDING.phone,
    website: company?.website?.trim() || DEFAULT_EMAIL_BRANDING.website,
    address: company?.address?.trim() || DEFAULT_EMAIL_BRANDING.address,
  };
}

async function syncEnrollmentRowToSheet(enrollmentId: string) {
  const row = await db.outreachEnrollment.findUnique({
    where: { id: enrollmentId },
    include: {
      client: { select: { id: true, name: true, companyName: true, email: true } },
      lead: { select: { id: true, name: true, company: true, email: true } },
    },
  });
  if (!row) return;
  await syncOutreachToSheet({
    id: row.id,
    clientId: row.clientId || row.leadId || row.id,
    clientName: row.client?.name || row.lead?.name,
    clientEmail: row.client?.email || row.lead?.email,
    companyName: row.client?.companyName || row.lead?.company,
    eligible: row.eligible,
    optedOut: row.optedOut,
    replied: row.replied,
    dailyStatus: row.dailyStatus,
    dailySentAt: row.dailySentAt,
    followUpDueAt: row.followUpDueAt,
    followUpStatus: row.followUpStatus,
    followUpSentAt: row.followUpSentAt,
    lastError: row.lastError,
    notes: row.notes,
  }).catch(() => undefined);
}

async function loadSuppressedEmailSet(): Promise<Set<string>> {
  const optedOutRows = await db.outreachEnrollment.findMany({
    where: { optedOut: true },
    include: {
      client: { select: { email: true } },
      lead: { select: { email: true } },
    },
  });
  const suppressed = new Set<string>();
  for (const row of optedOutRows) {
    const email = (row.client?.email || row.lead?.email || "").trim().toLowerCase();
    if (email) suppressed.add(email);
  }
  return suppressed;
}

export async function getDailyQuotaUsage(timeZone: string, dailyLimit: number) {
  const startOfDay = getStartOfLocalDayUtc(new Date(), timeZone);
  const sentToday = await db.outreachLog.count({
    where: {
      sentAt: { gte: startOfDay },
      campaignType: { in: ["DAILY", "FOLLOWUP"] },
      status: { in: ["SMTP_ACCEPTED", "DELIVERED", "SENT"] },
    },
  });
  const limit = Math.max(1, dailyLimit || 50);
  return {
    sentToday,
    dailyLimit: limit,
    remainingToday: Math.max(0, limit - sentToday),
  };
}

export async function syncEligibleOutreachQueue(options: { allowTestDomains?: boolean } = {}) {
  const [leads, clients, existingEnrollments, suppressedEmails] = await Promise.all([
    db.lead.findMany({
      where: { deletedAt: null },
      select: { id: true, email: true, status: true },
    }),
    db.client.findMany({
      where: { deletedAt: null },
      select: { id: true, email: true, status: true },
    }),
    db.outreachEnrollment.findMany({
      select: { id: true, leadId: true, clientId: true },
    }),
    loadSuppressedEmailSet(),
  ]);

  const enrolledLeadIds = new Set(existingEnrollments.map((e) => e.leadId).filter(Boolean));
  const enrolledClientIds = new Set(existingEnrollments.map((e) => e.clientId).filter(Boolean));
  const seenEmails = new Set<string>();

  const toCreate: Array<{
    leadId?: string;
    clientId?: string;
    eligible: boolean;
    dailyStatus: OutreachDailyStatus;
    deliveryStatus: OutreachDeliveryStatus;
    followUpStep: number;
    retryCount: number;
    followUpStatus: OutreachFollowUpStatus;
  }> = [];

  let excludedInvalid = 0;
  let suppressed = 0;
  let discoveredValid = 0;

  for (const lead of leads) {
    const check = validateOutreachEmail(lead.email, { allowTestDomains: options.allowTestDomains });
    if (!check.valid) {
      excludedInvalid += 1;
      continue;
    }
    discoveredValid += 1;
    if (enrolledLeadIds.has(lead.id)) {
      seenEmails.add(check.normalized);
      continue;
    }
    if (suppressedEmails.has(check.normalized)) {
      suppressed += 1;
      continue;
    }
    if (seenEmails.has(check.normalized)) continue;
    seenEmails.add(check.normalized);
    toCreate.push({
      leadId: lead.id,
      eligible: true,
      dailyStatus: "PENDING",
      deliveryStatus: "PENDING",
      followUpStep: 0,
      retryCount: 0,
      followUpStatus: "NOT_SCHEDULED",
    });
  }

  for (const client of clients) {
    if (client.status === "ARCHIVED") continue;
    const check = validateOutreachEmail(client.email, { allowTestDomains: options.allowTestDomains });
    if (!check.valid) {
      excludedInvalid += 1;
      continue;
    }
    discoveredValid += 1;
    if (enrolledClientIds.has(client.id)) {
      seenEmails.add(check.normalized);
      continue;
    }
    if (suppressedEmails.has(check.normalized)) {
      suppressed += 1;
      continue;
    }
    if (seenEmails.has(check.normalized)) continue;
    seenEmails.add(check.normalized);
    toCreate.push({
      clientId: client.id,
      eligible: true,
      dailyStatus: "PENDING",
      deliveryStatus: "PENDING",
      followUpStep: 0,
      retryCount: 0,
      followUpStatus: "NOT_SCHEDULED",
    });
  }

  let newlyEnrolled = 0;
  if (toCreate.length > 0) {
    const batchSize = 100;
    for (let i = 0; i < toCreate.length; i += batchSize) {
      const slice = toCreate.slice(i, i + batchSize);
      const res = await db.outreachEnrollment.createMany({ data: slice, skipDuplicates: true });
      newlyEnrolled += res.count;
    }
  }

  return {
    discoveredValid,
    newlyEnrolled,
    excludedInvalid,
    suppressed,
  };
}

export async function getOutreachWorkspace(user: CurrentUser) {
  if (!canAny(user, ["outreach.read", "outreach.manage"])) {
    throw new Error("You do not have permission to view Email Outreach.");
  }

  const [{ daily, followup }, enrollments, leads, clients, logs, branding] = await Promise.all([
    ensureDefaultOutreachCampaigns(),
    db.outreachEnrollment.findMany({
      include: {
        client: {
          select: {
            id: true,
            name: true,
            companyName: true,
            email: true,
            phone: true,
            city: true,
            country: true,
            status: true,
          },
        },
        lead: {
          select: {
            id: true,
            name: true,
            company: true,
            email: true,
            phone: true,
            status: true,
            source: true,
          },
        },
      },
      orderBy: { updatedAt: "desc" },
    }),
    db.lead.findMany({
      where: { deletedAt: null },
      select: {
        id: true,
        name: true,
        company: true,
        email: true,
        phone: true,
        status: true,
        source: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: "desc" },
    }),
    db.client.findMany({
      where: { deletedAt: null },
      select: {
        id: true,
        name: true,
        companyName: true,
        email: true,
        phone: true,
        city: true,
        country: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { name: "asc" },
    }),
    db.outreachLog.findMany({
      orderBy: { sentAt: "desc" },
      take: 250,
    }),
    loadEmailBranding(),
  ]);

  const quota = await getDailyQuotaUsage(daily.timezone, daily.dailyLimit);
  const automationStatus: AutomationStatus = !daily.enabled
    ? "DISABLED"
    : daily.paused
      ? "PAUSED"
      : "ACTIVE";

  const enrollmentByKey = new Map<string, OutreachEnrollmentRow>();
  for (const e of enrollments) {
    const key = e.leadId ? `lead:${e.leadId}` : e.clientId ? `client:${e.clientId}` : "";
    if (key) enrollmentByKey.set(key, e);
  }

  let totalValidContacts = 0;
  let excludedInvalidCount = 0;
  let contactedCount = 0;
  let pendingCount = 0;
  let processingCount = 0;
  let smtpAcceptedCount = 0;
  let deliveredCount = 0;
  let failedCount = 0;
  let repliedCount = 0;
  let unsubscribedCount = 0;
  let followUpsScheduledCount = 0;

  const allContacts = [
    ...leads.map((l) => ({ key: `lead:${l.id}`, email: l.email, archived: false })),
    ...clients.map((c) => ({ key: `client:${c.id}`, email: c.email, archived: c.status === "ARCHIVED" })),
  ];

  for (const contact of allContacts) {
    const enrollment = enrollmentByKey.get(contact.key);
    const check = validateOutreachEmail(contact.email);
    if (contact.archived || !check.valid) {
      excludedInvalidCount += 1;
      if (enrollment?.optedOut) unsubscribedCount += 1;
      continue;
    }

    totalValidContacts += 1;

    if (!enrollment) {
      pendingCount += 1;
      continue;
    }

    if (enrollment.optedOut || enrollment.deliveryStatus === "UNSUBSCRIBED") {
      unsubscribedCount += 1;
    } else if (enrollment.replied || enrollment.deliveryStatus === "REPLIED") {
      repliedCount += 1;
      contactedCount += 1;
    } else if (enrollment.deliveryStatus === "DELIVERED") {
      deliveredCount += 1;
      contactedCount += 1;
    } else if (enrollment.deliveryStatus === "PROCESSING") {
      processingCount += 1;
    } else if (enrollment.deliveryStatus === "FAILED" || enrollment.dailyStatus === "FAILED") {
      failedCount += 1;
    } else if (enrollment.deliveryStatus === "SMTP_ACCEPTED" || enrollment.dailyStatus === "SENT") {
      smtpAcceptedCount += 1;
      contactedCount += 1;
    } else if (enrollment.eligible) {
      pendingCount += 1;
    }

    if (enrollment.followUpStatus === "SCHEDULED" && !enrollment.optedOut && !enrollment.replied) {
      followUpsScheduledCount += 1;
    }
  }

  const nextScheduledRun = computeNextScheduledRun(daily.sendTime, daily.timezone, {
    quotaExhaustedToday: quota.remainingToday <= 0,
  });

  const denominator = Math.max(1, totalValidContacts - unsubscribedCount);
  const progressPct = Math.min(100, Math.round((contactedCount / denominator) * 100));

  return {
    dailyCampaign: daily,
    followUpCampaign: followup,
    enrollments,
    leads,
    clients,
    logs,
    companyBrand: branding.companyName,
    branding,
    emailAccount: getEmailAccountStatus(),
    canManage: can(user, "outreach.manage"),
    canImportLeads: can(user, "leads.create"),
    automation: {
      status: automationStatus,
      enabled: daily.enabled,
      paused: daily.paused,
      dailyLimit: quota.dailyLimit,
      sendTime: daily.sendTime,
      timezone: daily.timezone,
      sentToday: quota.sentToday,
      remainingToday: quota.remainingToday,
      nextScheduledRunIso: nextScheduledRun.toISOString(),
      lastRunAtIso: daily.lastRunAt ? daily.lastRunAt.toISOString() : null,
      totalValidContacts,
      excludedInvalidCount,
      contactedCount,
      pendingCount,
      processingCount,
      smtpAcceptedCount,
      deliveredCount,
      failedCount,
      repliedCount,
      unsubscribedCount,
      followUpsScheduledCount,
      progressPct,
    },
  };
}

export async function saveOutreachCampaignSettings(
  user: CurrentUser,
  type: OutreachCampaignType,
  input: {
    enabled: boolean;
    paused?: boolean;
    subjectTemplate: string;
    bodyTemplate: string;
    sendTime: string;
    timezone: string;
    dailyLimit: number;
    followUpDelayDays: number;
    followUp2DelayDays?: number;
    followUp3DelayDays?: number;
    followUp2Subject?: string;
    followUp2Body?: string;
    followUp3Subject?: string;
    followUp3Body?: string;
  },
) {
  if (!can(user, "outreach.manage")) {
    throw new Error("You do not have permission to configure Email Outreach.");
  }
  await ensureDefaultOutreachCampaigns();

  const subjectTemplate = input.subjectTemplate.trim();
  const bodyTemplate = input.bodyTemplate.trim();
  if (!subjectTemplate) throw new Error("Email subject template is required.");
  if (!bodyTemplate) throw new Error("Email body template is required.");

  const dailyLimit = Math.max(1, Math.min(500, Math.round(Number(input.dailyLimit) || 50)));
  const followUpDelayDays = Math.max(1, Math.min(90, Math.round(Number(input.followUpDelayDays) || 3)));
  const followUp2DelayDays = Math.max(1, Math.min(90, Math.round(Number(input.followUp2DelayDays) || 5)));
  const followUp3DelayDays = Math.max(1, Math.min(90, Math.round(Number(input.followUp3DelayDays) || 7)));
  const sendTime = /^\d{2}:\d{2}$/.test(input.sendTime.trim()) ? input.sendTime.trim() : "09:00";
  const timezone = input.timezone.trim() || DEFAULT_OUTREACH_TIMEZONE;
  if (!isValidTimeZone(timezone)) {
    throw new Error("Select a valid IANA timezone, such as America/New_York.");
  }

  const saved = await db.outreachCampaign.update({
    where: { type },
    data: {
      enabled: Boolean(input.enabled),
      ...(input.paused !== undefined ? { paused: Boolean(input.paused) } : {}),
      subjectTemplate,
      bodyTemplate,
      sendTime,
      timezone,
      dailyLimit,
      followUpDelayDays,
      followUp2DelayDays,
      followUp3DelayDays,
      ...(input.followUp2Subject !== undefined
        ? { followUp2Subject: input.followUp2Subject.trim() || DEFAULT_FOLLOWUP_2_SUBJECT }
        : {}),
      ...(input.followUp2Body !== undefined
        ? { followUp2Body: input.followUp2Body.trim() || DEFAULT_FOLLOWUP_2_BODY }
        : {}),
      ...(input.followUp3Subject !== undefined
        ? { followUp3Subject: input.followUp3Subject.trim() || DEFAULT_FOLLOWUP_3_SUBJECT }
        : {}),
      ...(input.followUp3Body !== undefined
        ? { followUp3Body: input.followUp3Body.trim() || DEFAULT_FOLLOWUP_3_BODY }
        : {}),
    },
  });

  // Keep schedule synchronized across Daily and Follow-Up campaigns
  if (type === "DAILY") {
    await db.outreachCampaign.update({
      where: { type: "FOLLOWUP" },
      data: { sendTime, timezone, dailyLimit },
    });
  }

  if (saved.enabled && !saved.paused) {
    await syncEligibleOutreachQueue();
  }

  await logActivity({
    userId: user.id,
    action: `outreach.${type.toLowerCase()}.updated`,
    entityType: "OutreachCampaign",
    entityId: saved.id,
    metadata: {
      enabled: saved.enabled,
      paused: saved.paused,
      sendTime: saved.sendTime,
      dailyLimit: saved.dailyLimit,
      followUpDelayDays: saved.followUpDelayDays,
      followUp2DelayDays: saved.followUp2DelayDays,
      followUp3DelayDays: saved.followUp3DelayDays,
    },
  }).catch(() => undefined);

  return saved;
}

export async function setOutreachAutomationState(
  user: CurrentUser,
  action: "enable" | "disable" | "start" | "pause" | "resume",
  options: { runImmediateBatch?: boolean; mailSender?: MailSenderFn } = {},
) {
  if (!can(user, "outreach.manage")) {
    throw new Error("You do not have permission to control Email Outreach automation.");
  }
  await ensureDefaultOutreachCampaigns();

  const nextState =
    action === "disable"
      ? { enabled: false, paused: false }
      : action === "pause"
        ? { paused: true }
        : { enabled: true, paused: false };

  await Promise.all([
    db.outreachCampaign.update({ where: { type: "DAILY" }, data: nextState }),
    db.outreachCampaign.update({ where: { type: "FOLLOWUP" }, data: nextState }),
  ]);

  let queueSync: Awaited<ReturnType<typeof syncEligibleOutreachQueue>> | null = null;
  let batchResult: { daily: BatchSendSummary; followup: BatchSendSummary } | null = null;

  if (action === "enable" || action === "start" || action === "resume") {
    queueSync = await syncEligibleOutreachQueue();
  }

  if (action === "start" && options.runImmediateBatch) {
    const followup = await runFollowUpOutreachBatch({
      actorUserId: user.id,
      senderName: user.name,
      mailSender: options.mailSender,
      ignoreEnabledFlag: false,
    });
    const daily = await runDailyOutreachBatch({
      actorUserId: user.id,
      senderName: user.name,
      mailSender: options.mailSender,
      ignoreEnabledFlag: false,
    });
    batchResult = { daily, followup };
  }

  await logActivity({
    userId: user.id,
    action: `outreach.automation.${action}`,
    entityType: "OutreachCampaign",
    entityId: "DAILY",
    metadata: {
      action,
      newlyEnrolled: queueSync?.newlyEnrolled ?? 0,
      sent: (batchResult?.daily.sent ?? 0) + (batchResult?.followup.sent ?? 0),
    },
  }).catch(() => undefined);

  return { action, queueSync, batchResult };
}

export async function testOutreachSmtp(user: CurrentUser) {
  if (!canAny(user, ["outreach.read", "outreach.manage"])) {
    throw new Error("You do not have permission to test SMTP.");
  }
  return verifySmtpConnection();
}

export async function setRecipientsOutreachEligibility(
  user: CurrentUser,
  targets: OutreachTarget[],
  eligible: boolean,
) {
  if (!can(user, "outreach.manage")) {
    throw new Error("You do not have permission to manage outreach recipients.");
  }

  const seen = new Set<string>();
  let updated = 0;

  for (const target of targets) {
    if (!target.id) continue;
    const key = `${target.kind}:${target.id}`;
    if (seen.has(key)) continue;
    seen.add(key);

    if (target.kind === "lead") {
      const lead = await db.lead.findFirst({ where: { id: target.id, deletedAt: null }, select: { id: true } });
      if (!lead) continue;
      const existing = await db.outreachEnrollment.findUnique({ where: { leadId: target.id } });
      if (existing) {
        await db.outreachEnrollment.update({
          where: { id: existing.id },
          data: { eligible: existing.optedOut ? false : eligible },
        });
        await syncEnrollmentRowToSheet(existing.id);
      } else if (eligible) {
        const created = await db.outreachEnrollment.create({
          data: {
            leadId: target.id,
            eligible: true,
            dailyStatus: "PENDING",
            deliveryStatus: "PENDING",
            followUpStep: 0,
            retryCount: 0,
            followUpStatus: "NOT_SCHEDULED",
          },
          select: { id: true },
        });
        await syncEnrollmentRowToSheet(created.id);
      }
      updated += 1;
    } else {
      const client = await db.client.findFirst({ where: { id: target.id, deletedAt: null }, select: { id: true } });
      if (!client) continue;
      const existing = await db.outreachEnrollment.findUnique({ where: { clientId: target.id } });
      if (existing) {
        await db.outreachEnrollment.update({
          where: { id: existing.id },
          data: { eligible: existing.optedOut ? false : eligible },
        });
        await syncEnrollmentRowToSheet(existing.id);
      } else if (eligible) {
        const created = await db.outreachEnrollment.create({
          data: {
            clientId: target.id,
            eligible: true,
            dailyStatus: "PENDING",
            deliveryStatus: "PENDING",
            followUpStep: 0,
            retryCount: 0,
            followUpStatus: "NOT_SCHEDULED",
          },
          select: { id: true },
        });
        await syncEnrollmentRowToSheet(created.id);
      }
      updated += 1;
    }
  }

  return { updated };
}

export async function setClientsOutreachEligibility(
  user: CurrentUser,
  clientIds: string[],
  eligible: boolean,
) {
  return setRecipientsOutreachEligibility(
    user,
    clientIds.map((id) => ({ kind: "client" as const, id })),
    eligible,
  );
}

export async function updateRecipientOutreachEnrollment(
  user: CurrentUser,
  target: OutreachTarget,
  input: {
    eligible?: boolean;
    optedOut?: boolean;
    replied?: boolean;
    deliveryStatus?: OutreachDeliveryStatus;
    followUpDueAt?: string | null;
    customFollowUpSubject?: string | null;
    customFollowUpBody?: string | null;
    notes?: string | null;
  },
) {
  if (!can(user, "outreach.manage")) {
    throw new Error("You do not have permission to update outreach recipients.");
  }

  const existing =
    target.kind === "lead"
      ? await db.outreachEnrollment.findUnique({ where: { leadId: target.id } })
      : await db.outreachEnrollment.findUnique({ where: { clientId: target.id } });

  const now = new Date();
  const nextOptedOut = input.optedOut !== undefined ? input.optedOut : (existing?.optedOut ?? false);
  const nextReplied = input.replied !== undefined ? input.replied : (existing?.replied ?? false);
  const nextEligible = nextOptedOut
    ? false
    : input.eligible !== undefined
      ? input.eligible
      : (existing?.eligible ?? true);

  let dailyStatus: OutreachDailyStatus = existing?.dailyStatus ?? "PENDING";
  if (nextOptedOut && dailyStatus === "PENDING") {
    dailyStatus = "OPTED_OUT";
  } else if (!nextOptedOut && dailyStatus === "OPTED_OUT") {
    dailyStatus = "PENDING";
  }

  let deliveryStatus: OutreachDeliveryStatus =
    input.deliveryStatus ?? existing?.deliveryStatus ?? "PENDING";
  if (nextOptedOut) {
    deliveryStatus = "UNSUBSCRIBED";
  } else if (nextReplied) {
    deliveryStatus = "REPLIED";
  } else if (deliveryStatus === "UNSUBSCRIBED" && !nextOptedOut) {
    deliveryStatus = dailyStatus === "SENT" ? "SMTP_ACCEPTED" : "PENDING";
  } else if (deliveryStatus === "REPLIED" && !nextReplied) {
    deliveryStatus = dailyStatus === "SENT" ? "SMTP_ACCEPTED" : "PENDING";
  }

  let followUpStatus: OutreachFollowUpStatus = existing?.followUpStatus ?? "NOT_SCHEDULED";
  let followUpDueAt: Date | null = existing?.followUpDueAt ?? null;

  if (input.followUpDueAt !== undefined) {
    if (input.followUpDueAt) {
      const parsed = new Date(input.followUpDueAt);
      if (Number.isNaN(parsed.getTime())) throw new Error("Invalid follow-up due date.");
      followUpDueAt = parsed;
      if (!nextOptedOut && !nextReplied && followUpStatus !== "SENT") {
        followUpStatus = "SCHEDULED";
      }
    } else {
      followUpDueAt = null;
      if (followUpStatus === "SCHEDULED") followUpStatus = "NOT_SCHEDULED";
    }
  }

  if (nextOptedOut && followUpStatus !== "SENT") {
    followUpStatus = "STOPPED_OPTED_OUT";
  } else if (nextReplied && followUpStatus !== "SENT") {
    followUpStatus = "STOPPED_REPLIED";
  } else if (
    !nextOptedOut &&
    !nextReplied &&
    (followUpStatus === "STOPPED_OPTED_OUT" || followUpStatus === "STOPPED_REPLIED")
  ) {
    followUpStatus = followUpDueAt ? "SCHEDULED" : "NOT_SCHEDULED";
  }

  const data = {
    eligible: nextEligible,
    optedOut: nextOptedOut,
    optedOutAt: nextOptedOut ? (existing?.optedOutAt ?? now) : null,
    replied: nextReplied,
    repliedAt: nextReplied ? (existing?.repliedAt ?? now) : null,
    dailyStatus,
    deliveryStatus,
    followUpDueAt,
    followUpStatus,
    ...(input.customFollowUpSubject !== undefined
      ? { customFollowUpSubject: input.customFollowUpSubject?.trim() || null }
      : {}),
    ...(input.customFollowUpBody !== undefined
      ? { customFollowUpBody: input.customFollowUpBody?.trim() || null }
      : {}),
    ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
  };

  const saved = existing
    ? await db.outreachEnrollment.update({ where: { id: existing.id }, data })
    : await db.outreachEnrollment.create({
        data: {
          ...(target.kind === "lead" ? { leadId: target.id } : { clientId: target.id }),
          ...data,
        },
      });

  await syncEnrollmentRowToSheet(saved.id);
  return saved;
}

export async function updateOutreachEnrollment(
  user: CurrentUser,
  clientId: string,
  input: Parameters<typeof updateRecipientOutreachEnrollment>[2],
) {
  return updateRecipientOutreachEnrollment(user, { kind: "client", id: clientId }, input);
}

export async function confirmOutreachLogDelivered(user: CurrentUser, logId: string) {
  if (!can(user, "outreach.manage")) {
    throw new Error("You do not have permission to confirm email delivery.");
  }
  const log = await db.outreachLog.findUnique({ where: { id: logId } });
  if (!log) throw new Error("Outreach log entry not found.");
  if (log.status !== "SMTP_ACCEPTED" && log.status !== "SENT") {
    throw new Error("Only SMTP-accepted emails can be marked as confirmed delivered.");
  }
  await db.outreachLog.update({ where: { id: log.id }, data: { status: "DELIVERED" } });
  if (log.enrollmentId) {
    const enr = await db.outreachEnrollment.findUnique({ where: { id: log.enrollmentId } });
    if (enr && !enr.optedOut && !enr.replied) {
      await db.outreachEnrollment.update({
        where: { id: enr.id },
        data: { deliveryStatus: "DELIVERED" },
      });
    }
  }
  return { ok: true };
}

export async function processClientUnsubscribe(tokenTarget: string) {
  const isLead = tokenTarget.startsWith("lead:");
  const targetId = isLead ? tokenTarget.slice(5) : tokenTarget;

  if (isLead) {
    const lead = await db.lead.findUnique({
      where: { id: targetId },
      select: { id: true, name: true, email: true },
    });
    if (!lead) return null;
    const existing = await db.outreachEnrollment.findUnique({ where: { leadId: targetId } });
    const now = new Date();
    const dailyStatus: OutreachDailyStatus = existing?.dailyStatus === "SENT" ? "SENT" : "OPTED_OUT";
    const followUpStatus: OutreachFollowUpStatus =
      existing?.followUpStatus === "SENT" ? "SENT" : "STOPPED_OPTED_OUT";
    const saved = existing
      ? await db.outreachEnrollment.update({
          where: { id: existing.id },
          data: {
            eligible: false,
            optedOut: true,
            optedOutAt: existing.optedOutAt ?? now,
            dailyStatus,
            deliveryStatus: "UNSUBSCRIBED",
            followUpStatus,
          },
        })
      : await db.outreachEnrollment.create({
          data: {
            leadId: targetId,
            eligible: false,
            optedOut: true,
            optedOutAt: now,
            dailyStatus: "OPTED_OUT",
            deliveryStatus: "UNSUBSCRIBED",
            followUpStatus: "STOPPED_OPTED_OUT",
          },
        });
    await syncEnrollmentRowToSheet(saved.id);
    return lead;
  }

  const client = await db.client.findUnique({
    where: { id: targetId },
    select: { id: true, name: true, email: true },
  });
  if (!client) return null;

  const existing = await db.outreachEnrollment.findUnique({ where: { clientId: targetId } });
  const now = new Date();
  const dailyStatus: OutreachDailyStatus = existing?.dailyStatus === "SENT" ? "SENT" : "OPTED_OUT";
  const followUpStatus: OutreachFollowUpStatus =
    existing?.followUpStatus === "SENT" ? "SENT" : "STOPPED_OPTED_OUT";

  const saved = existing
    ? await db.outreachEnrollment.update({
        where: { id: existing.id },
        data: {
          eligible: false,
          optedOut: true,
          optedOutAt: existing.optedOutAt ?? now,
          dailyStatus,
          deliveryStatus: "UNSUBSCRIBED",
          followUpStatus,
        },
      })
    : await db.outreachEnrollment.create({
        data: {
          clientId: targetId,
          eligible: false,
          optedOut: true,
          optedOutAt: now,
          dailyStatus: "OPTED_OUT",
          deliveryStatus: "UNSUBSCRIBED",
          followUpStatus: "STOPPED_OPTED_OUT",
        },
      });

  await syncEnrollmentRowToSheet(saved.id);
  return client;
}

export async function sendSingleOutreachEmail(
  user: CurrentUser,
  input: {
    target: OutreachTarget;
    subjectTemplate: string;
    bodyTemplate: string;
    scheduleFollowUp?: boolean;
  },
  mailSender: MailSenderFn = sendMail,
) {
  if (!can(user, "outreach.manage")) {
    throw new Error("You do not have permission to send outreach emails.");
  }

  const subjectTemplate = input.subjectTemplate.trim();
  const bodyTemplate = input.bodyTemplate.trim();
  if (!subjectTemplate) throw new Error("Email subject is required.");
  if (!bodyTemplate) throw new Error("Email message body is required.");

  const [{ daily, followup }, branding, logoAttachment, suppressedEmails] = await Promise.all([
    ensureDefaultOutreachCampaigns(),
    loadEmailBranding(),
    loadBrandLogoAttachment(),
    loadSuppressedEmailSet(),
  ]);

  const lead =
    input.target.kind === "lead"
      ? await db.lead.findFirst({ where: { id: input.target.id, deletedAt: null } })
      : null;
  const client =
    input.target.kind === "client"
      ? await db.client.findFirst({ where: { id: input.target.id, deletedAt: null } })
      : null;

  if (!lead && !client) {
    throw new Error("Selected recipient was not found.");
  }

  const rawEmail = lead?.email || client?.email;
  const emailCheck = validateOutreachEmail(rawEmail);
  if (!emailCheck.valid) {
    throw new Error(`Cannot send to this contact: ${emailCheck.reason}.`);
  }
  const recipientEmail = emailCheck.normalized;

  const existingEnrollment =
    input.target.kind === "lead"
      ? await db.outreachEnrollment.findUnique({ where: { leadId: input.target.id } })
      : await db.outreachEnrollment.findUnique({ where: { clientId: input.target.id } });

  if (existingEnrollment?.optedOut || suppressedEmails.has(recipientEmail)) {
    throw new Error("This recipient has unsubscribed or is on the suppression list.");
  }

  const recipientName = lead?.name || client?.name || "there";
  const recipientCompany = lead?.company || client?.companyName || recipientName;
  const unsubKey = lead ? `lead:${lead.id}` : client!.id;
  const unsubscribeUrl = buildUnsubscribeUrl(unsubKey);

  const ctx = {
    clientName: recipientName,
    companyName: recipientCompany,
    email: recipientEmail,
    phone: lead?.phone || client?.phone || "",
    city: client?.city || "",
    country: client?.country || "",
    senderName: user.name,
    companyBrand: branding.companyName,
    unsubscribeUrl,
  };

  const renderedSubject = renderOutreachTemplate(subjectTemplate, ctx);
  const renderedBody = renderOutreachTemplate(bodyTemplate, ctx);
  const fullBranding: EmailBrandSignature = {
    ...branding,
    unsubscribeUrl,
    logoCid: logoAttachment ? BRAND_LOGO_CID : null,
  };
  const html = buildOutreachHtml(renderedBody, fullBranding);
  const text = buildOutreachPlainText(renderedBody, fullBranding);

  const result = await mailSender({
    to: recipientEmail,
    subject: renderedSubject,
    text,
    html,
    replyTo: branding.email,
    headers: { "List-Unsubscribe": `<${unsubscribeUrl}>` },
    attachments: logoAttachment ? [logoAttachment] : undefined,
  });

  const now = new Date();
  const delayDays = Math.max(1, followup.followUpDelayDays || daily.followUpDelayDays || 3);
  const shouldScheduleFollowUp = input.scheduleFollowUp !== false && !existingEnrollment?.replied;

  let enrollmentId = existingEnrollment?.id || null;
  if (result.sent) {
    const enrollmentData = {
      eligible: true,
      dailyStatus: "SENT" as OutreachDailyStatus,
      deliveryStatus: "SMTP_ACCEPTED" as OutreachDeliveryStatus,
      dailySentAt: existingEnrollment?.dailySentAt ?? now,
      lastAttemptAt: now,
      retryCount: 0,
      lastError: null,
      ...(shouldScheduleFollowUp && existingEnrollment?.followUpStatus !== "SENT"
        ? {
            followUpStatus: "SCHEDULED" as OutreachFollowUpStatus,
            followUpDueAt:
              existingEnrollment?.followUpDueAt ??
              addLocalCampaignDays(now, delayDays, daily.sendTime, daily.timezone),
          }
        : {}),
    };

    const savedEnrollment = existingEnrollment
      ? await db.outreachEnrollment.update({ where: { id: existingEnrollment.id }, data: enrollmentData })
      : await db.outreachEnrollment.create({
          data: {
            ...(lead ? { leadId: lead.id } : { clientId: client!.id }),
            followUpStep: 0,
            followUpStatus: shouldScheduleFollowUp ? "SCHEDULED" : "NOT_SCHEDULED",
            ...enrollmentData,
          },
        });
    enrollmentId = savedEnrollment.id;
    await syncEnrollmentRowToSheet(savedEnrollment.id);
  } else if (existingEnrollment) {
    await db.outreachEnrollment.update({
      where: { id: existingEnrollment.id },
      data: { lastError: result.reason, lastAttemptAt: now },
    });
  }

  await db.outreachLog.create({
    data: {
      enrollmentId,
      clientId: client?.id ?? null,
      leadId: lead?.id ?? null,
      recipientEmail,
      recipientName,
      campaignType: "DAILY",
      subject: renderedSubject,
      body: renderedBody,
      status: result.sent ? "SMTP_ACCEPTED" : "FAILED",
      messageId: result.sent ? result.messageId || null : null,
      smtpResponse: result.sent ? result.response || null : null,
      error: result.sent ? null : result.reason,
      sentAt: now,
    },
  });

  if (!result.sent) {
    throw new Error(result.reason);
  }

  await logActivity({
    userId: user.id,
    action: "outreach.single.sent",
    entityType: lead ? "Lead" : "Client",
    entityId: lead?.id || client!.id,
    metadata: { to: recipientEmail, messageId: result.messageId },
  }).catch(() => undefined);

  return {
    ok: true,
    recipientName,
    recipientEmail,
    messageId: result.messageId,
    smtpResponse: result.response || "SMTP Accepted",
  };
}

export async function sendOutreachTestEmail(
  user: CurrentUser,
  input: {
    type: OutreachCampaignType;
    toEmail: string;
    clientId?: string;
    leadId?: string;
    subjectTemplate: string;
    bodyTemplate: string;
  },
  mailSender: MailSenderFn = sendMail,
) {
  if (!can(user, "outreach.manage")) {
    throw new Error("You do not have permission to send test outreach emails.");
  }
  const toEmail = input.toEmail.trim().toLowerCase();
  if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
    throw new Error("Enter a valid recipient email address for the test send.");
  }

  const [branding, sampleClient, sampleLead, logoAttachment] = await Promise.all([
    loadEmailBranding(),
    input.clientId ? db.client.findUnique({ where: { id: input.clientId } }) : Promise.resolve(null),
    input.leadId ? db.lead.findUnique({ where: { id: input.leadId } }) : Promise.resolve(null),
    loadBrandLogoAttachment(),
  ]);

  const fallbackLead =
    !sampleClient && !sampleLead
      ? await db.lead.findFirst({ where: { deletedAt: null }, orderBy: { createdAt: "desc" } })
      : null;
  const activeLead = sampleLead || fallbackLead;

  const targetName = sampleClient?.name || activeLead?.name || "Alex Morgan";
  const targetCompany = sampleClient?.companyName || activeLead?.company || targetName || "Acme Corp";
  const targetEmail = sampleClient?.email || activeLead?.email || toEmail;
  const targetPhone = sampleClient?.phone || activeLead?.phone || "+1 555-0100";
  const unsubTarget = sampleClient?.id || (activeLead ? `lead:${activeLead.id}` : "preview-recipient");

  const ctx = {
    clientName: targetName,
    companyName: targetCompany,
    email: targetEmail,
    phone: targetPhone,
    city: sampleClient?.city || "",
    country: sampleClient?.country || "",
    senderName: user.name,
    companyBrand: branding.companyName,
    unsubscribeUrl: buildUnsubscribeUrl(unsubTarget),
  };

  const renderedSubject = `[TEST] ${renderOutreachTemplate(input.subjectTemplate, ctx)}`;
  const renderedBody = renderOutreachTemplate(input.bodyTemplate, ctx);
  const fullBranding: EmailBrandSignature = {
    ...branding,
    unsubscribeUrl: ctx.unsubscribeUrl,
    logoCid: logoAttachment ? BRAND_LOGO_CID : null,
  };
  const html = buildOutreachHtml(renderedBody, fullBranding);
  const text = buildOutreachPlainText(renderedBody, fullBranding);

  const result = await mailSender({
    to: toEmail,
    subject: renderedSubject,
    text,
    html,
    replyTo: branding.email,
    attachments: logoAttachment ? [logoAttachment] : undefined,
  });

  await db.outreachLog.create({
    data: {
      clientId: sampleClient?.id ?? null,
      leadId: activeLead?.id ?? null,
      recipientEmail: toEmail,
      recipientName: targetName,
      campaignType: "TEST",
      subject: renderedSubject,
      body: renderedBody,
      status: result.sent ? "SMTP_ACCEPTED" : "FAILED",
      messageId: result.sent ? result.messageId : null,
      smtpResponse: result.sent ? (result.response || null) : null,
      error: result.sent ? null : result.reason,
      sentAt: new Date(),
    },
  });

  if (!result.sent) {
    throw new Error(result.reason);
  }
  return {
    ok: true,
    messageId: result.messageId,
    smtpResponse: result.response || "SMTP Accepted",
  };
}

export interface BatchSendSummary {
  campaignType: OutreachCampaignType;
  sent: number;
  skipped: number;
  failed: number;
  remainingDailyQuota: number;
  errors: string[];
  results: Array<{
    enrollmentId: string;
    recipientName: string;
    recipientEmail: string;
    status: "SMTP_ACCEPTED" | "SKIPPED" | "FAILED";
    step?: number;
    messageId?: string;
    error?: string;
  }>;
}

function resolveEnrollmentRecipient(enrollment: OutreachEnrollmentRow): {
  kind: "client" | "lead";
  targetId: string;
  name: string;
  companyName: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  country: string | null;
  deleted: boolean;
  dedupeSuffix: string;
  unsubTokenKey: string;
} | null {
  if (enrollment.client) {
    const c: ClientRow = enrollment.client;
    return {
      kind: "client",
      targetId: c.id,
      name: c.name,
      companyName: c.companyName || c.name,
      email: c.email,
      phone: c.phone,
      city: c.city,
      country: c.country,
      deleted: Boolean(c.deletedAt) || c.status === "ARCHIVED",
      dedupeSuffix: c.id,
      unsubTokenKey: c.id,
    };
  }
  if (enrollment.lead) {
    const l: LeadRow = enrollment.lead;
    return {
      kind: "lead",
      targetId: l.id,
      name: l.name,
      companyName: l.company || l.name,
      email: l.email,
      phone: l.phone,
      city: null,
      country: null,
      deleted: Boolean(l.deletedAt),
      dedupeSuffix: `lead:${l.id}`,
      unsubTokenKey: `lead:${l.id}`,
    };
  }
  return null;
}

async function recoverStaleProcessingEnrollments() {
  const cutoff = new Date(Date.now() - STALE_PROCESSING_MS);
  await db.outreachEnrollment.updateMany({
    where: {
      deliveryStatus: "PROCESSING",
      lastAttemptAt: { lte: cutoff },
    },
    data: { deliveryStatus: "PENDING" },
  });
}

export async function runDailyOutreachBatch(options: {
  actorUserId?: string;
  senderName?: string;
  mailSender?: MailSenderFn;
  ignoreEnabledFlag?: boolean;
  enrollmentIds?: string[];
  maxToSend?: number;
  allowTestDomains?: boolean;
} = {}): Promise<BatchSendSummary> {
  const mailSender = options.mailSender ?? sendMail;
  const isRealSmtp = mailSender === sendMail;
  const { daily, followup } = await ensureDefaultOutreachCampaigns();

  if (!options.ignoreEnabledFlag && (!daily.enabled || daily.paused)) {
    const q = await getDailyQuotaUsage(daily.timezone, daily.dailyLimit);
    return {
      campaignType: "DAILY",
      sent: 0,
      skipped: 0,
      failed: 0,
      remainingDailyQuota: q.remainingToday,
      errors: [],
      results: [],
    };
  }

  await recoverStaleProcessingEnrollments();
  const quota = await getDailyQuotaUsage(daily.timezone, daily.dailyLimit);
  const budget = Math.min(
    quota.remainingToday,
    options.maxToSend !== undefined ? Math.max(0, options.maxToSend) : quota.remainingToday,
  );

  if (budget <= 0) {
    return {
      campaignType: "DAILY",
      sent: 0,
      skipped: 0,
      failed: 0,
      remainingDailyQuota: 0,
      errors: [],
      results: [],
    };
  }

  const [branding, logoAttachment, suppressedEmails] = await Promise.all([
    loadEmailBranding(),
    loadBrandLogoAttachment(),
    loadSuppressedEmailSet(),
  ]);
  const companyBrand = branding.companyName;
  const senderName = options.senderName || companyBrand;

  const enrollments: OutreachEnrollmentRow[] = await db.outreachEnrollment.findMany({
    where: {
      eligible: true,
      dailyStatus: "PENDING",
      ...(options.enrollmentIds?.length ? { id: { in: options.enrollmentIds } } : {}),
    },
    include: { client: true, lead: true },
    orderBy: { createdAt: "asc" },
    take: Math.max(budget * 2, 50),
  });

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  const errors: string[] = [];
  const results: BatchSendSummary["results"] = [];
  const sentEmailsThisBatch = new Set<string>();

  for (const enrollment of enrollments) {
    if (sent >= budget) break;

    if (enrollment.deliveryStatus === "PROCESSING") {
      skipped += 1;
      continue;
    }

    const recipient = resolveEnrollmentRecipient(enrollment);
    if (!recipient || recipient.deleted) {
      skipped += 1;
      continue;
    }

    if (enrollment.optedOut) {
      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: {
          dailyStatus: "OPTED_OUT",
          deliveryStatus: "UNSUBSCRIBED",
          followUpStatus: "STOPPED_OPTED_OUT",
          eligible: false,
        },
      });
      await syncEnrollmentRowToSheet(enrollment.id);
      skipped += 1;
      results.push({
        enrollmentId: enrollment.id,
        recipientName: recipient.name,
        recipientEmail: recipient.email || "",
        status: "SKIPPED",
        error: "Opted out / unsubscribed",
      });
      continue;
    }

    const emailCheck = validateOutreachEmail(recipient.email, {
      allowTestDomains: options.allowTestDomains,
    });
    if (!emailCheck.valid) {
      await db.outreachLog.create({
        data: {
          enrollmentId: enrollment.id,
          clientId: recipient.kind === "client" ? recipient.targetId : null,
          leadId: recipient.kind === "lead" ? recipient.targetId : null,
          recipientEmail: recipient.email || "(missing)",
          recipientName: recipient.name,
          campaignType: "DAILY",
          subject: daily.subjectTemplate,
          body: "",
          status: "SKIPPED",
          error: emailCheck.reason,
          sentAt: new Date(),
        },
      });
      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: { eligible: false, lastError: emailCheck.reason },
      });
      skipped += 1;
      results.push({
        enrollmentId: enrollment.id,
        recipientName: recipient.name,
        recipientEmail: recipient.email || "",
        status: "SKIPPED",
        error: emailCheck.reason,
      });
      continue;
    }

    const recipientEmail = emailCheck.normalized;

    if (suppressedEmails.has(recipientEmail)) {
      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: {
          optedOut: true,
          eligible: false,
          dailyStatus: "OPTED_OUT",
          deliveryStatus: "UNSUBSCRIBED",
          followUpStatus: "STOPPED_OPTED_OUT",
        },
      });
      skipped += 1;
      results.push({
        enrollmentId: enrollment.id,
        recipientName: recipient.name,
        recipientEmail,
        status: "SKIPPED",
        error: "Email address is on suppression list",
      });
      continue;
    }

    const dedupeKey = `daily:${recipient.dedupeSuffix}`;
    const alreadySent =
      sentEmailsThisBatch.has(recipientEmail) ||
      Boolean(await db.outreachLog.findUnique({ where: { dedupeKey }, select: { id: true } }));

    if (alreadySent) {
      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: { dailyStatus: "SENT", deliveryStatus: "SMTP_ACCEPTED" },
      });
      skipped += 1;
      continue;
    }

    // Mark as PROCESSING before calling SMTP
    const attemptAt = new Date();
    await db.outreachEnrollment.update({
      where: { id: enrollment.id },
      data: { deliveryStatus: "PROCESSING", lastAttemptAt: attemptAt },
    });

    const unsubscribeUrl = buildUnsubscribeUrl(recipient.unsubTokenKey);
    const ctx = {
      clientName: recipient.name,
      companyName: recipient.companyName,
      email: recipientEmail,
      phone: recipient.phone,
      city: recipient.city,
      country: recipient.country,
      senderName,
      companyBrand,
      unsubscribeUrl,
    };
    const subject = renderOutreachTemplate(daily.subjectTemplate, ctx);
    const body = renderOutreachTemplate(daily.bodyTemplate, ctx);
    const fullBranding: EmailBrandSignature = {
      ...branding,
      unsubscribeUrl,
      logoCid: logoAttachment ? BRAND_LOGO_CID : null,
    };
    const html = buildOutreachHtml(body, fullBranding);
    const text = buildOutreachPlainText(body, fullBranding);

    try {
      const result = await mailSender({
        to: recipientEmail,
        subject,
        text,
        html,
        replyTo: branding.email,
        headers: { "List-Unsubscribe": `<${unsubscribeUrl}>` },
        attachments: logoAttachment ? [logoAttachment] : undefined,
      });

      const now = new Date();
      if (!result.sent) {
        const nextRetry = (enrollment.retryCount || 0) + 1;
        const exhausted = nextRetry >= MAX_SEND_RETRIES;
        failed += 1;
        errors.push(`${recipient.name}: ${result.reason}`);
        await db.outreachLog.create({
          data: {
            enrollmentId: enrollment.id,
            clientId: recipient.kind === "client" ? recipient.targetId : null,
            leadId: recipient.kind === "lead" ? recipient.targetId : null,
            recipientEmail,
            recipientName: recipient.name,
            campaignType: "DAILY",
            subject,
            body,
            status: "FAILED",
            error: result.reason,
            sentAt: now,
          },
        });
        await db.outreachEnrollment.update({
          where: { id: enrollment.id },
          data: {
            retryCount: nextRetry,
            dailyStatus: exhausted ? "FAILED" : "PENDING",
            deliveryStatus: exhausted ? "FAILED" : "PENDING",
            lastError: result.reason,
          },
        });
        await syncEnrollmentRowToSheet(enrollment.id);
        results.push({
          enrollmentId: enrollment.id,
          recipientName: recipient.name,
          recipientEmail,
          status: "FAILED",
          error: result.reason,
        });
        continue;
      }

      const delayDays = Math.max(1, followup.followUpDelayDays || daily.followUpDelayDays || 3);
      const followUpDueAt =
        enrollment.followUpDueAt ??
        addLocalCampaignDays(now, delayDays, daily.sendTime, daily.timezone);
      const nextFollowUpStatus: OutreachFollowUpStatus = enrollment.optedOut
        ? "STOPPED_OPTED_OUT"
        : enrollment.replied
          ? "STOPPED_REPLIED"
          : "SCHEDULED";

      await db.outreachLog.create({
        data: {
          enrollmentId: enrollment.id,
          clientId: recipient.kind === "client" ? recipient.targetId : null,
          leadId: recipient.kind === "lead" ? recipient.targetId : null,
          recipientEmail,
          recipientName: recipient.name,
          campaignType: "DAILY",
          subject,
          body,
          status: "SMTP_ACCEPTED",
          dedupeKey,
          messageId: result.messageId || null,
          smtpResponse: result.response || null,
          sentAt: now,
        },
      });

      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: {
          dailyStatus: "SENT",
          deliveryStatus: "SMTP_ACCEPTED",
          dailySentAt: now,
          retryCount: 0,
          followUpStep: 0,
          followUpDueAt,
          followUpStatus: nextFollowUpStatus,
          lastError: null,
        },
      });

      await syncEnrollmentRowToSheet(enrollment.id);
      sentEmailsThisBatch.add(recipientEmail);
      sent += 1;
      results.push({
        enrollmentId: enrollment.id,
        recipientName: recipient.name,
        recipientEmail,
        status: "SMTP_ACCEPTED",
        messageId: result.messageId,
      });

      if (isRealSmtp && sent < budget) {
        await sleep(REAL_SMTP_DELAY_MS);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const nextRetry = (enrollment.retryCount || 0) + 1;
      const exhausted = nextRetry >= MAX_SEND_RETRIES;
      failed += 1;
      errors.push(`${recipient.name}: ${msg}`);
      await db.outreachLog.create({
        data: {
          enrollmentId: enrollment.id,
          clientId: recipient.kind === "client" ? recipient.targetId : null,
          leadId: recipient.kind === "lead" ? recipient.targetId : null,
          recipientEmail,
          recipientName: recipient.name,
          campaignType: "DAILY",
          subject,
          body,
          status: "FAILED",
          error: msg,
          sentAt: new Date(),
        },
      });
      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: {
          retryCount: nextRetry,
          dailyStatus: exhausted ? "FAILED" : "PENDING",
          deliveryStatus: exhausted ? "FAILED" : "PENDING",
          lastError: msg,
        },
      });
      await syncEnrollmentRowToSheet(enrollment.id);
      results.push({
        enrollmentId: enrollment.id,
        recipientName: recipient.name,
        recipientEmail,
        status: "FAILED",
        error: msg,
      });
    }
  }

  await db.outreachCampaign.update({
    where: { type: "DAILY" },
    data: { lastRunAt: new Date() },
  });

  if (options.actorUserId) {
    await logActivity({
      userId: options.actorUserId,
      action: "outreach.daily.run",
      entityType: "OutreachCampaign",
      entityId: daily.id,
      metadata: { sent, skipped, failed },
    }).catch(() => undefined);
  }

  return {
    campaignType: "DAILY",
    sent,
    skipped,
    failed,
    remainingDailyQuota: Math.max(0, quota.remainingToday - sent),
    errors,
    results,
  };
}

function resolveFollowUpStageTemplate(
  step: number,
  followup: OutreachCampaignRow,
  enrollment: OutreachEnrollmentRow,
): { subjectTpl: string; bodyTpl: string } {
  if (step === 1) {
    return {
      subjectTpl: enrollment.customFollowUpSubject?.trim() || followup.subjectTemplate || DEFAULT_FOLLOWUP_SUBJECT,
      bodyTpl: enrollment.customFollowUpBody?.trim() || followup.bodyTemplate || DEFAULT_FOLLOWUP_BODY,
    };
  }
  if (step === 2) {
    return {
      subjectTpl: followup.followUp2Subject?.trim() || DEFAULT_FOLLOWUP_2_SUBJECT,
      bodyTpl: followup.followUp2Body?.trim() || DEFAULT_FOLLOWUP_2_BODY,
    };
  }
  return {
    subjectTpl: followup.followUp3Subject?.trim() || DEFAULT_FOLLOWUP_3_SUBJECT,
    bodyTpl: followup.followUp3Body?.trim() || DEFAULT_FOLLOWUP_3_BODY,
  };
}

export async function runFollowUpOutreachBatch(options: {
  actorUserId?: string;
  senderName?: string;
  mailSender?: MailSenderFn;
  ignoreEnabledFlag?: boolean;
  enrollmentIds?: string[];
  includeNotYetDue?: boolean;
  maxToSend?: number;
  allowTestDomains?: boolean;
} = {}): Promise<BatchSendSummary> {
  const mailSender = options.mailSender ?? sendMail;
  const isRealSmtp = mailSender === sendMail;
  const { daily, followup } = await ensureDefaultOutreachCampaigns();

  if (!options.ignoreEnabledFlag && (!followup.enabled || followup.paused)) {
    const q = await getDailyQuotaUsage(daily.timezone, daily.dailyLimit);
    return {
      campaignType: "FOLLOWUP",
      sent: 0,
      skipped: 0,
      failed: 0,
      remainingDailyQuota: q.remainingToday,
      errors: [],
      results: [],
    };
  }

  await recoverStaleProcessingEnrollments();
  const quota = await getDailyQuotaUsage(daily.timezone, daily.dailyLimit);
  const budget = Math.min(
    quota.remainingToday,
    options.maxToSend !== undefined ? Math.max(0, options.maxToSend) : quota.remainingToday,
  );

  if (budget <= 0) {
    return {
      campaignType: "FOLLOWUP",
      sent: 0,
      skipped: 0,
      failed: 0,
      remainingDailyQuota: 0,
      errors: [],
      results: [],
    };
  }

  const [branding, logoAttachment, suppressedEmails] = await Promise.all([
    loadEmailBranding(),
    loadBrandLogoAttachment(),
    loadSuppressedEmailSet(),
  ]);
  const companyBrand = branding.companyName;
  const senderName = options.senderName || companyBrand;
  const now = new Date();

  const enrollments: OutreachEnrollmentRow[] = await db.outreachEnrollment.findMany({
    where: {
      followUpStatus: "SCHEDULED",
      ...(options.includeNotYetDue ? {} : { followUpDueAt: { lte: now } }),
      ...(options.enrollmentIds?.length ? { id: { in: options.enrollmentIds } } : {}),
    },
    include: { client: true, lead: true },
    orderBy: { followUpDueAt: "asc" },
    take: Math.max(budget * 2, 50),
  });

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  const errors: string[] = [];
  const results: BatchSendSummary["results"] = [];

  for (const enrollment of enrollments) {
    if (sent >= budget) break;

    const recipient = resolveEnrollmentRecipient(enrollment);
    if (!recipient || recipient.deleted) {
      skipped += 1;
      continue;
    }

    if (enrollment.optedOut) {
      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: { followUpStatus: "STOPPED_OPTED_OUT", deliveryStatus: "UNSUBSCRIBED", eligible: false },
      });
      await syncEnrollmentRowToSheet(enrollment.id);
      skipped += 1;
      continue;
    }
    if (enrollment.replied) {
      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: { followUpStatus: "STOPPED_REPLIED", deliveryStatus: "REPLIED" },
      });
      await syncEnrollmentRowToSheet(enrollment.id);
      skipped += 1;
      continue;
    }

    const emailCheck = validateOutreachEmail(recipient.email, {
      allowTestDomains: options.allowTestDomains,
    });
    if (!emailCheck.valid) {
      skipped += 1;
      continue;
    }
    const recipientEmail = emailCheck.normalized;

    if (suppressedEmails.has(recipientEmail)) {
      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: { optedOut: true, eligible: false, followUpStatus: "STOPPED_OPTED_OUT", deliveryStatus: "UNSUBSCRIBED" },
      });
      skipped += 1;
      continue;
    }

    const nextStep = Math.min(3, (enrollment.followUpStep || 0) + 1);
    const dedupeKey = `followup:step${nextStep}:${recipient.dedupeSuffix}`;
    const alreadySent = await db.outreachLog.findUnique({ where: { dedupeKey }, select: { id: true } });
    if (alreadySent) {
      const done = nextStep >= 3;
      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: {
          followUpStep: nextStep,
          followUpStatus: done ? "SENT" : "SCHEDULED",
          ...(done ? { followUpDueAt: null } : {}),
        },
      });
      skipped += 1;
      continue;
    }

    const { subjectTpl, bodyTpl } = resolveFollowUpStageTemplate(nextStep, followup, enrollment);
    const unsubscribeUrl = buildUnsubscribeUrl(recipient.unsubTokenKey);
    const ctx = {
      clientName: recipient.name,
      companyName: recipient.companyName,
      email: recipientEmail,
      phone: recipient.phone,
      city: recipient.city,
      country: recipient.country,
      senderName,
      companyBrand,
      unsubscribeUrl,
    };
    const subject = renderOutreachTemplate(subjectTpl, ctx);
    const body = renderOutreachTemplate(bodyTpl, ctx);
    const fullBranding: EmailBrandSignature = {
      ...branding,
      unsubscribeUrl,
      logoCid: logoAttachment ? BRAND_LOGO_CID : null,
    };
    const html = buildOutreachHtml(body, fullBranding);
    const text = buildOutreachPlainText(body, fullBranding);

    const prevDeliveryStatus = enrollment.deliveryStatus;
    await db.outreachEnrollment.update({
      where: { id: enrollment.id },
      data: { deliveryStatus: "PROCESSING", lastAttemptAt: new Date() },
    });

    try {
      const result = await mailSender({
        to: recipientEmail,
        subject,
        text,
        html,
        replyTo: branding.email,
        headers: { "List-Unsubscribe": `<${unsubscribeUrl}>` },
        attachments: logoAttachment ? [logoAttachment] : undefined,
      });

      const sentAt = new Date();
      if (!result.sent) {
        const nextRetry = (enrollment.retryCount || 0) + 1;
        const exhausted = nextRetry >= MAX_SEND_RETRIES;
        failed += 1;
        errors.push(`${recipient.name}: ${result.reason}`);
        await db.outreachLog.create({
          data: {
            enrollmentId: enrollment.id,
            clientId: recipient.kind === "client" ? recipient.targetId : null,
            leadId: recipient.kind === "lead" ? recipient.targetId : null,
            recipientEmail,
            recipientName: recipient.name,
            campaignType: "FOLLOWUP",
            followUpStep: nextStep,
            subject,
            body,
            status: "FAILED",
            error: result.reason,
            sentAt,
          },
        });
        await db.outreachEnrollment.update({
          where: { id: enrollment.id },
          data: {
            retryCount: nextRetry,
            deliveryStatus: exhausted ? "FAILED" : prevDeliveryStatus,
            ...(exhausted ? { followUpStatus: "SKIPPED" as OutreachFollowUpStatus } : {}),
            lastError: result.reason,
          },
        });
        await syncEnrollmentRowToSheet(enrollment.id);
        results.push({
          enrollmentId: enrollment.id,
          recipientName: recipient.name,
          recipientEmail,
          status: "FAILED",
          step: nextStep,
          error: result.reason,
        });
        continue;
      }

      await db.outreachLog.create({
        data: {
          enrollmentId: enrollment.id,
          clientId: recipient.kind === "client" ? recipient.targetId : null,
          leadId: recipient.kind === "lead" ? recipient.targetId : null,
          recipientEmail,
          recipientName: recipient.name,
          campaignType: "FOLLOWUP",
          followUpStep: nextStep,
          subject,
          body,
          status: "SMTP_ACCEPTED",
          dedupeKey,
          messageId: result.messageId || null,
          smtpResponse: result.response || null,
          sentAt,
        },
      });

      // Schedule next follow-up stage: Step 1 -> +5d (Step 2) -> +7d (Final Step 3) -> Complete
      let nextStatus: OutreachFollowUpStatus = "SENT";
      let nextDueAt: Date | null = null;
      if (nextStep === 1) {
        const delay2 = Math.max(1, followup.followUp2DelayDays || 5);
        nextStatus = "SCHEDULED";
        nextDueAt = addLocalCampaignDays(sentAt, delay2, followup.sendTime, followup.timezone);
      } else if (nextStep === 2) {
        const delay3 = Math.max(1, followup.followUp3DelayDays || 7);
        nextStatus = "SCHEDULED";
        nextDueAt = addLocalCampaignDays(sentAt, delay3, followup.sendTime, followup.timezone);
      }

      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: {
          followUpStep: nextStep,
          followUpStatus: nextStatus,
          followUpSentAt: sentAt,
          followUpDueAt: nextDueAt,
          deliveryStatus: "SMTP_ACCEPTED",
          retryCount: 0,
          lastError: null,
        },
      });

      await syncEnrollmentRowToSheet(enrollment.id);
      sent += 1;
      results.push({
        enrollmentId: enrollment.id,
        recipientName: recipient.name,
        recipientEmail,
        status: "SMTP_ACCEPTED",
        step: nextStep,
        messageId: result.messageId,
      });

      if (isRealSmtp && sent < budget) {
        await sleep(REAL_SMTP_DELAY_MS);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const nextRetry = (enrollment.retryCount || 0) + 1;
      const exhausted = nextRetry >= MAX_SEND_RETRIES;
      failed += 1;
      errors.push(`${recipient.name}: ${msg}`);
      await db.outreachLog.create({
        data: {
          enrollmentId: enrollment.id,
          clientId: recipient.kind === "client" ? recipient.targetId : null,
          leadId: recipient.kind === "lead" ? recipient.targetId : null,
          recipientEmail,
          recipientName: recipient.name,
          campaignType: "FOLLOWUP",
          followUpStep: nextStep,
          subject,
          body,
          status: "FAILED",
          error: msg,
          sentAt: new Date(),
        },
      });
      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: {
          retryCount: nextRetry,
          deliveryStatus: exhausted ? "FAILED" : prevDeliveryStatus,
          ...(exhausted ? { followUpStatus: "SKIPPED" as OutreachFollowUpStatus } : {}),
          lastError: msg,
        },
      });
      await syncEnrollmentRowToSheet(enrollment.id);
      results.push({
        enrollmentId: enrollment.id,
        recipientName: recipient.name,
        recipientEmail,
        status: "FAILED",
        step: nextStep,
        error: msg,
      });
    }
  }

  await db.outreachCampaign.update({
    where: { type: "FOLLOWUP" },
    data: { lastRunAt: new Date() },
  });

  if (options.actorUserId) {
    await logActivity({
      userId: options.actorUserId,
      action: "outreach.followup.run",
      entityType: "OutreachCampaign",
      entityId: followup.id,
      metadata: { sent, skipped, failed },
    }).catch(() => undefined);
  }

  return {
    campaignType: "FOLLOWUP",
    sent,
    skipped,
    failed,
    remainingDailyQuota: Math.max(0, quota.remainingToday - sent),
    errors,
    results,
  };
}

export async function sendSelectedRecipientsOutreach(
  user: CurrentUser,
  targets: OutreachTarget[],
  options: { mailSender?: MailSenderFn; allowTestDomains?: boolean } = {},
) {
  if (!can(user, "outreach.manage")) {
    throw new Error("You do not have permission to send outreach emails.");
  }
  if (!targets.length) {
    throw new Error("Select at least one lead or client first.");
  }

  await setRecipientsOutreachEligibility(user, targets, true);

  const leadIds = targets.filter((t) => t.kind === "lead").map((t) => t.id);
  const clientIds = targets.filter((t) => t.kind === "client").map((t) => t.id);

  const [leadEnrollments, clientEnrollments] = await Promise.all([
    leadIds.length
      ? db.outreachEnrollment.findMany({ where: { leadId: { in: leadIds } }, select: { id: true } })
      : Promise.resolve([]),
    clientIds.length
      ? db.outreachEnrollment.findMany({ where: { clientId: { in: clientIds } }, select: { id: true } })
      : Promise.resolve([]),
  ]);

  const enrollmentIds = [...leadEnrollments, ...clientEnrollments].map((e) => e.id);
  if (!enrollmentIds.length) {
    throw new Error("No eligible recipients found for the selected contacts.");
  }

  return runDailyOutreachBatch({
    actorUserId: user.id,
    senderName: user.name,
    mailSender: options.mailSender,
    ignoreEnabledFlag: true,
    enrollmentIds,
    allowTestDomains: options.allowTestDomains,
  });
}

export async function runAutomatedOutreachTick(options: {
  force?: boolean;
  mailSender?: MailSenderFn;
  allowTestDomains?: boolean;
} = {}) {
  const { daily, followup } = await ensureDefaultOutreachCampaigns();
  const now = new Date();
  const quotaBefore = await getDailyQuotaUsage(daily.timezone, daily.dailyLimit);
  const nextScheduledRun = computeNextScheduledRun(daily.sendTime, daily.timezone, {
    now,
    quotaExhaustedToday: quotaBefore.remainingToday <= 0,
  });

  if (!daily.enabled && !followup.enabled) {
    return {
      ran: false,
      reason: "Automation is disabled.",
      status: "DISABLED" as AutomationStatus,
      sentToday: quotaBefore.sentToday,
      remainingToday: quotaBefore.remainingToday,
      nextScheduledRun: nextScheduledRun.toISOString(),
    };
  }

  if (daily.paused && followup.paused) {
    return {
      ran: false,
      reason: "Automation is paused.",
      status: "PAUSED" as AutomationStatus,
      sentToday: quotaBefore.sentToday,
      remainingToday: quotaBefore.remainingToday,
      nextScheduledRun: nextScheduledRun.toISOString(),
    };
  }

  if (!options.force && !isAtOrPastDailySendTime(daily.sendTime, daily.timezone, now)) {
    return {
      ran: false,
      reason: `Waiting for scheduled daily send time (${daily.sendTime} ${daily.timezone}).`,
      status: "ACTIVE" as AutomationStatus,
      sentToday: quotaBefore.sentToday,
      remainingToday: quotaBefore.remainingToday,
      nextScheduledRun: nextScheduledRun.toISOString(),
    };
  }

  if (quotaBefore.remainingToday <= 0) {
    return {
      ran: false,
      reason: `Daily limit of ${quotaBefore.dailyLimit} emails reached for today. Will resume tomorrow automatically.`,
      status: "ACTIVE" as AutomationStatus,
      sentToday: quotaBefore.sentToday,
      remainingToday: 0,
      nextScheduledRun: nextScheduledRun.toISOString(),
    };
  }

  const queueSync = await syncEligibleOutreachQueue({ allowTestDomains: options.allowTestDomains });

  // Process due follow-ups first, then initial daily emails within shared daily limit
  const followupSummary =
    followup.enabled && !followup.paused
      ? await runFollowUpOutreachBatch({
          mailSender: options.mailSender,
          ignoreEnabledFlag: false,
          maxToSend: quotaBefore.remainingToday,
          allowTestDomains: options.allowTestDomains,
        })
      : {
          campaignType: "FOLLOWUP" as const,
          sent: 0,
          skipped: 0,
          failed: 0,
          remainingDailyQuota: quotaBefore.remainingToday,
          errors: [],
          results: [],
        };

  const remainingForDaily = Math.max(0, quotaBefore.remainingToday - followupSummary.sent);
  const dailySummary =
    daily.enabled && !daily.paused && remainingForDaily > 0
      ? await runDailyOutreachBatch({
          mailSender: options.mailSender,
          ignoreEnabledFlag: false,
          maxToSend: remainingForDaily,
          allowTestDomains: options.allowTestDomains,
        })
      : {
          campaignType: "DAILY" as const,
          sent: 0,
          skipped: 0,
          failed: 0,
          remainingDailyQuota: remainingForDaily,
          errors: [],
          results: [],
        };

  const totalSentNow = followupSummary.sent + dailySummary.sent;
  const sentToday = quotaBefore.sentToday + totalSentNow;
  const remainingToday = Math.max(0, quotaBefore.dailyLimit - sentToday);

  return {
    ran: true,
    status: "ACTIVE" as AutomationStatus,
    queueSync,
    sentToday,
    remainingToday,
    nextScheduledRun: computeNextScheduledRun(daily.sendTime, daily.timezone, {
      now: new Date(),
      quotaExhaustedToday: remainingToday <= 0,
    }).toISOString(),
    daily: dailySummary,
    followup: followupSummary,
  };
}
