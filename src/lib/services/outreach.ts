import "server-only";
import { db } from "@/lib/db";
import type {
  ClientRow,
  LeadRow,
  OutreachCampaignRow,
  OutreachCampaignType,
  OutreachDailyStatus,
  OutreachEnrollmentRow,
  OutreachFollowUpStatus,
} from "@/lib/db/types";
import { logActivity } from "@/lib/activity";
import { BRAND_LOGO_CID, getEmailAccountStatus, loadBrandLogoAttachment, sendMail } from "@/lib/email";
import { syncOutreachToSheet } from "@/lib/google-sheets";
import {
  DEFAULT_DAILY_BODY,
  DEFAULT_DAILY_SUBJECT,
  DEFAULT_EMAIL_BRANDING,
  DEFAULT_FOLLOWUP_BODY,
  DEFAULT_FOLLOWUP_SUBJECT,
  buildOutreachHtml,
  buildOutreachPlainText,
  buildUnsubscribeUrl,
  renderOutreachTemplate,
  type EmailBrandSignature,
} from "@/lib/outreach/template";
import { can, canAny } from "@/lib/permissions/access";
import type { CurrentUser } from "@/types/auth";

export type MailSenderFn = typeof sendMail;
export type OutreachTarget = { kind: "client" | "lead"; id: string };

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
        subjectTemplate: DEFAULT_DAILY_SUBJECT,
        bodyTemplate: DEFAULT_DAILY_BODY,
        sendTime: "09:00",
        timezone: "Asia/Karachi",
        dailyLimit: 50,
        followUpDelayDays: 3,
      },
    }),
    db.outreachCampaign.upsert({
      where: { type: "FOLLOWUP" },
      update: {},
      create: {
        type: "FOLLOWUP",
        name: "Follow-Up Sequence",
        enabled: false,
        subjectTemplate: DEFAULT_FOLLOWUP_SUBJECT,
        bodyTemplate: DEFAULT_FOLLOWUP_BODY,
        sendTime: "10:00",
        timezone: "Asia/Karachi",
        dailyLimit: 50,
        followUpDelayDays: 3,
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
  });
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
      },
      orderBy: { name: "asc" },
    }),
    db.outreachLog.findMany({
      orderBy: { sentAt: "desc" },
      take: 100,
    }),
    loadEmailBranding(),
  ]);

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
  };
}

export async function saveOutreachCampaignSettings(
  user: CurrentUser,
  type: OutreachCampaignType,
  input: {
    enabled: boolean;
    subjectTemplate: string;
    bodyTemplate: string;
    sendTime: string;
    timezone: string;
    dailyLimit: number;
    followUpDelayDays: number;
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
  const sendTime = /^\d{2}:\d{2}$/.test(input.sendTime.trim()) ? input.sendTime.trim() : "09:00";

  const saved = await db.outreachCampaign.update({
    where: { type },
    data: {
      enabled: Boolean(input.enabled),
      subjectTemplate,
      bodyTemplate,
      sendTime,
      timezone: input.timezone.trim() || "Asia/Karachi",
      dailyLimit,
      followUpDelayDays,
    },
  });

  await logActivity({
    userId: user.id,
    action: `outreach.${type.toLowerCase()}.updated`,
    entityType: "OutreachCampaign",
    entityId: saved.id,
    metadata: { enabled: saved.enabled, sendTime: saved.sendTime, followUpDelayDays: saved.followUpDelayDays },
  }).catch(() => undefined);

  return saved;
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
  } else if (!nextOptedOut && !nextReplied && (followUpStatus === "STOPPED_OPTED_OUT" || followUpStatus === "STOPPED_REPLIED")) {
    followUpStatus = followUpDueAt ? "SCHEDULED" : "NOT_SCHEDULED";
  }

  const data = {
    eligible: nextEligible,
    optedOut: nextOptedOut,
    optedOutAt: nextOptedOut ? (existing?.optedOutAt ?? now) : null,
    replied: nextReplied,
    repliedAt: nextReplied ? (existing?.repliedAt ?? now) : null,
    dailyStatus,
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

export async function processClientUnsubscribe(tokenTarget: string) {
  const isLead = tokenTarget.startsWith("lead:");
  const targetId = isLead ? tokenTarget.slice(5) : tokenTarget;

  if (isLead) {
    const lead = await db.lead.findUnique({ where: { id: targetId }, select: { id: true, name: true, email: true } });
    if (!lead) return null;
    const existing = await db.outreachEnrollment.findUnique({ where: { leadId: targetId } });
    const now = new Date();
    const dailyStatus: OutreachDailyStatus = existing?.dailyStatus === "SENT" ? "SENT" : "OPTED_OUT";
    const followUpStatus: OutreachFollowUpStatus = existing?.followUpStatus === "SENT" ? "SENT" : "STOPPED_OPTED_OUT";
    const saved = existing
      ? await db.outreachEnrollment.update({
          where: { id: existing.id },
          data: { eligible: false, optedOut: true, optedOutAt: existing.optedOutAt ?? now, dailyStatus, followUpStatus },
        })
      : await db.outreachEnrollment.create({
          data: {
            leadId: targetId,
            eligible: false,
            optedOut: true,
            optedOutAt: now,
            dailyStatus: "OPTED_OUT",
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
  const followUpStatus: OutreachFollowUpStatus = existing?.followUpStatus === "SENT" ? "SENT" : "STOPPED_OPTED_OUT";

  const saved = existing
    ? await db.outreachEnrollment.update({
        where: { id: existing.id },
        data: {
          eligible: false,
          optedOut: true,
          optedOutAt: existing.optedOutAt ?? now,
          dailyStatus,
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
          followUpStatus: "STOPPED_OPTED_OUT",
        },
      });

  await syncEnrollmentRowToSheet(saved.id);
  return client;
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
      status: result.sent ? "SENT" : "FAILED",
      messageId: result.sent ? result.messageId : null,
      error: result.sent ? null : result.reason,
      sentAt: new Date(),
    },
  });

  if (!result.sent) {
    throw new Error(result.reason);
  }
  return { ok: true, messageId: result.messageId };
}

export interface BatchSendSummary {
  campaignType: OutreachCampaignType;
  sent: number;
  skipped: number;
  failed: number;
  errors: string[];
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

export async function runDailyOutreachBatch(options: {
  actorUserId?: string;
  senderName?: string;
  mailSender?: MailSenderFn;
  ignoreEnabledFlag?: boolean;
  enrollmentIds?: string[];
} = {}): Promise<BatchSendSummary> {
  const mailSender = options.mailSender ?? sendMail;
  const { daily, followup } = await ensureDefaultOutreachCampaigns();

  if (!options.ignoreEnabledFlag && !daily.enabled) {
    return { campaignType: "DAILY", sent: 0, skipped: 0, failed: 0, errors: [] };
  }

  const [branding, logoAttachment] = await Promise.all([
    loadEmailBranding(),
    loadBrandLogoAttachment(),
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
    take: daily.dailyLimit,
  });

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const enrollment of enrollments) {
    const recipient = resolveEnrollmentRecipient(enrollment);
    if (!recipient || recipient.deleted) {
      skipped += 1;
      continue;
    }

    if (enrollment.optedOut) {
      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: { dailyStatus: "OPTED_OUT", followUpStatus: "STOPPED_OPTED_OUT", eligible: false },
      });
      await syncEnrollmentRowToSheet(enrollment.id);
      skipped += 1;
      continue;
    }

    const recipientEmail = recipient.email?.trim().toLowerCase();
    if (!recipientEmail) {
      await db.outreachLog.create({
        data: {
          enrollmentId: enrollment.id,
          clientId: recipient.kind === "client" ? recipient.targetId : null,
          leadId: recipient.kind === "lead" ? recipient.targetId : null,
          recipientEmail: "(missing)",
          recipientName: recipient.name,
          campaignType: "DAILY",
          subject: daily.subjectTemplate,
          body: "",
          status: "SKIPPED",
          error: "Recipient does not have an email address.",
          sentAt: new Date(),
        },
      });
      skipped += 1;
      continue;
    }

    const dedupeKey = `daily:${recipient.dedupeSuffix}`;
    const alreadySent = await db.outreachLog.findUnique({ where: { dedupeKey }, select: { id: true } });
    if (alreadySent) {
      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: { dailyStatus: "SENT" },
      });
      skipped += 1;
      continue;
    }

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
          data: { lastError: result.reason },
        });
        await syncEnrollmentRowToSheet(enrollment.id);
        continue;
      }

      const delayDays = Math.max(1, followup.followUpDelayDays || daily.followUpDelayDays || 3);
      const followUpDueAt = enrollment.followUpDueAt ?? new Date(now.getTime() + delayDays * 24 * 60 * 60 * 1000);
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
          status: "SENT",
          dedupeKey,
          messageId: result.messageId || null,
          sentAt: now,
        },
      });

      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: {
          dailyStatus: "SENT",
          dailySentAt: now,
          followUpDueAt,
          followUpStatus: nextFollowUpStatus,
          lastError: null,
        },
      });

      await syncEnrollmentRowToSheet(enrollment.id);
      sent += 1;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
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
        data: { lastError: msg },
      });
      await syncEnrollmentRowToSheet(enrollment.id);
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

  return { campaignType: "DAILY", sent, skipped, failed, errors };
}

export async function runFollowUpOutreachBatch(options: {
  actorUserId?: string;
  senderName?: string;
  mailSender?: MailSenderFn;
  ignoreEnabledFlag?: boolean;
  enrollmentIds?: string[];
  includeNotYetDue?: boolean;
} = {}): Promise<BatchSendSummary> {
  const mailSender = options.mailSender ?? sendMail;
  const { followup } = await ensureDefaultOutreachCampaigns();

  if (!options.ignoreEnabledFlag && !followup.enabled) {
    return { campaignType: "FOLLOWUP", sent: 0, skipped: 0, failed: 0, errors: [] };
  }

  const [branding, logoAttachment] = await Promise.all([
    loadEmailBranding(),
    loadBrandLogoAttachment(),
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
    take: followup.dailyLimit,
  });

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const enrollment of enrollments) {
    const recipient = resolveEnrollmentRecipient(enrollment);
    if (!recipient || recipient.deleted) {
      skipped += 1;
      continue;
    }

    if (enrollment.optedOut) {
      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: { followUpStatus: "STOPPED_OPTED_OUT", eligible: false },
      });
      await syncEnrollmentRowToSheet(enrollment.id);
      skipped += 1;
      continue;
    }
    if (enrollment.replied) {
      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: { followUpStatus: "STOPPED_REPLIED" },
      });
      await syncEnrollmentRowToSheet(enrollment.id);
      skipped += 1;
      continue;
    }

    const recipientEmail = recipient.email?.trim().toLowerCase();
    if (!recipientEmail) {
      skipped += 1;
      continue;
    }

    const dedupeKey = `followup:${recipient.dedupeSuffix}`;
    const alreadySent = await db.outreachLog.findUnique({ where: { dedupeKey }, select: { id: true } });
    if (alreadySent) {
      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: { followUpStatus: "SENT" },
      });
      skipped += 1;
      continue;
    }

    const subjectTpl = enrollment.customFollowUpSubject?.trim() || followup.subjectTemplate;
    const bodyTpl = enrollment.customFollowUpBody?.trim() || followup.bodyTemplate;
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
            subject,
            body,
            status: "FAILED",
            error: result.reason,
            sentAt,
          },
        });
        await db.outreachEnrollment.update({
          where: { id: enrollment.id },
          data: { lastError: result.reason },
        });
        await syncEnrollmentRowToSheet(enrollment.id);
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
          subject,
          body,
          status: "SENT",
          dedupeKey,
          messageId: result.messageId || null,
          sentAt,
        },
      });

      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: {
          followUpStatus: "SENT",
          followUpSentAt: sentAt,
          lastError: null,
        },
      });

      await syncEnrollmentRowToSheet(enrollment.id);
      sent += 1;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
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
          subject,
          body,
          status: "FAILED",
          error: msg,
          sentAt: new Date(),
        },
      });
      await db.outreachEnrollment.update({
        where: { id: enrollment.id },
        data: { lastError: msg },
      });
      await syncEnrollmentRowToSheet(enrollment.id);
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

  return { campaignType: "FOLLOWUP", sent, skipped, failed, errors };
}
