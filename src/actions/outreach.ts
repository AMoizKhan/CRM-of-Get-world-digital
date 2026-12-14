"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { safeError } from "@/lib/activity";
import type { OutreachCampaignType, OutreachDeliveryStatus } from "@/lib/db/types";
import {
  confirmOutreachLogDelivered,
  runDailyOutreachBatch,
  runFollowUpOutreachBatch,
  saveOutreachCampaignSettings,
  sendOutreachTestEmail,
  sendSelectedRecipientsOutreach,
  sendSingleOutreachEmail,
  setOutreachAutomationState,
  setRecipientsOutreachEligibility,
  syncEligibleOutreachQueue,
  testOutreachSmtp,
  updateRecipientOutreachEnrollment,
  type OutreachTarget,
} from "@/lib/services/outreach";
import type { ActionResult } from "@/types/auth";

export async function saveOutreachCampaignAction(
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
): Promise<ActionResult> {
  try {
    const auth = await authorize("outreach.manage");
    if (!auth.ok) return auth;
    await saveOutreachCampaignSettings(auth.user, type, input);
    revalidatePath("/dashboard/outreach");
    return {
      ok: true,
      message:
        type === "DAILY"
          ? "Daily outreach template and schedule saved."
          : "3-stage follow-up sequence templates and delays saved.",
    };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function setOutreachAutomationAction(
  action: "enable" | "disable" | "start" | "pause" | "resume",
  options?: { runImmediateBatch?: boolean },
): Promise<ActionResult> {
  try {
    const auth = await authorize("outreach.manage");
    if (!auth.ok) return auth;
    const res = await setOutreachAutomationState(auth.user, action, {
      runImmediateBatch: options?.runImmediateBatch,
    });
    revalidatePath("/dashboard/outreach");

    if (action === "pause") {
      return { ok: true, message: "Outreach automation paused. Queue progress is preserved." };
    }
    if (action === "disable") {
      return { ok: true, message: "Outreach automation disabled." };
    }
    if (action === "resume") {
      return {
        ok: true,
        message: `Outreach automation resumed (${res.queueSync?.newlyEnrolled ?? 0} new eligible contact(s) queued).`,
      };
    }
    if (action === "start" && res.batchResult) {
      const sent = res.batchResult.daily.sent + res.batchResult.followup.sent;
      const failed = res.batchResult.daily.failed + res.batchResult.followup.failed;
      const skipped = res.batchResult.daily.skipped + res.batchResult.followup.skipped;
      if (failed > 0 && sent === 0) {
        return {
          ok: false,
          error:
            res.batchResult.daily.errors[0] ||
            res.batchResult.followup.errors[0] ||
            "SMTP failed while starting outreach.",
        };
      }
      return {
        ok: true,
        message: `Outreach started & automated: ${sent} SMTP accepted, ${skipped} skipped${failed ? `, ${failed} failed` : ""}.`,
      };
    }
    return {
      ok: true,
      message: `Automation enabled (${res.queueSync?.discoveredValid ?? 0} valid contacts tracked, ${res.queueSync?.newlyEnrolled ?? 0} newly queued).`,
    };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function syncEligibleQueueAction(): Promise<ActionResult> {
  try {
    const auth = await authorize("outreach.manage");
    if (!auth.ok) return auth;
    const res = await syncEligibleOutreachQueue();
    revalidatePath("/dashboard/outreach");
    return {
      ok: true,
      message: `Queue synced: ${res.discoveredValid} valid contacts, ${res.newlyEnrolled} newly added, ${res.excludedInvalid} invalid/test excluded.`,
    };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function testSmtpConnectionAction(): Promise<
  | { ok: true; message?: string; data: { latencyMs: number; host: string | null; port: number; from: string } }
  | { ok: false; error: string }
> {
  try {
    const auth = await authorize("outreach.manage");
    if (!auth.ok) return auth;
    const result = await testOutreachSmtp(auth.user);
    if (!result.ok) {
      return { ok: false, error: result.error || result.message };
    }
    return {
      ok: true,
      message: result.message,
      data: { latencyMs: result.latencyMs, host: result.host, port: result.port, from: result.from },
    };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function setRecipientsEligibilityAction(
  targets: OutreachTarget[],
  eligible: boolean,
): Promise<ActionResult> {
  try {
    const auth = await authorize("outreach.manage");
    if (!auth.ok) return auth;
    const res = await setRecipientsOutreachEligibility(auth.user, targets, eligible);
    revalidatePath("/dashboard/outreach");
    return {
      ok: true,
      message: eligible
        ? `${res.updated} contact(s) added to outreach queue.`
        : `${res.updated} contact(s) paused from outreach.`,
    };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function setClientsEligibilityAction(
  clientIds: string[],
  eligible: boolean,
): Promise<ActionResult> {
  return setRecipientsEligibilityAction(
    clientIds.map((id) => ({ kind: "client" as const, id })),
    eligible,
  );
}

export async function updateRecipientEnrollmentAction(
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
): Promise<ActionResult> {
  try {
    const auth = await authorize("outreach.manage");
    if (!auth.ok) return auth;
    await updateRecipientOutreachEnrollment(auth.user, target, input);
    revalidatePath("/dashboard/outreach");
    return { ok: true, message: "Contact outreach status updated." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function updateEnrollmentAction(
  clientId: string,
  input: Parameters<typeof updateRecipientEnrollmentAction>[1],
): Promise<ActionResult> {
  return updateRecipientEnrollmentAction({ kind: "client", id: clientId }, input);
}

export async function confirmDeliveryAction(logId: string): Promise<ActionResult> {
  try {
    const auth = await authorize("outreach.manage");
    if (!auth.ok) return auth;
    await confirmOutreachLogDelivered(auth.user, logId);
    revalidatePath("/dashboard/outreach");
    return { ok: true, message: "Delivery marked as confirmed." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function sendSingleEmailAction(input: {
  target: OutreachTarget;
  subjectTemplate: string;
  bodyTemplate: string;
  scheduleFollowUp?: boolean;
}): Promise<
  | { ok: true; message?: string; data: { recipientEmail: string; messageId: string; smtpResponse: string } }
  | { ok: false; error: string }
> {
  try {
    const auth = await authorize("outreach.manage");
    if (!auth.ok) return auth;
    const res = await sendSingleOutreachEmail(auth.user, input);
    revalidatePath("/dashboard/outreach");
    return {
      ok: true,
      message: `Email accepted by SMTP for ${res.recipientName} (${res.recipientEmail}).`,
      data: {
        recipientEmail: res.recipientEmail,
        messageId: res.messageId,
        smtpResponse: res.smtpResponse,
      },
    };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function sendTestOutreachAction(input: {
  type: OutreachCampaignType;
  toEmail: string;
  clientId?: string;
  leadId?: string;
  subjectTemplate: string;
  bodyTemplate: string;
}): Promise<
  | { ok: true; message?: string; data: { messageId: string; smtpResponse: string } }
  | { ok: false; error: string }
> {
  try {
    const auth = await authorize("outreach.manage");
    if (!auth.ok) return auth;
    const res = await sendOutreachTestEmail(auth.user, input);
    revalidatePath("/dashboard/outreach");
    return {
      ok: true,
      message: `Test email accepted by SMTP for ${input.toEmail.trim()}.`,
      data: { messageId: res.messageId, smtpResponse: res.smtpResponse },
    };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function sendSelectedRecipientsAction(targets: OutreachTarget[]): Promise<ActionResult> {
  try {
    const auth = await authorize("outreach.manage");
    if (!auth.ok) return auth;
    const summary = await sendSelectedRecipientsOutreach(auth.user, targets);
    revalidatePath("/dashboard/outreach");
    if (summary.failed > 0 && summary.sent === 0) {
      return { ok: false, error: summary.errors[0] || "Could not send emails via SMTP." };
    }
    if (summary.sent === 0 && summary.skipped > 0) {
      return {
        ok: true,
        message: `0 sent — ${summary.skipped} skipped (already sent, opted out, or invalid/test email).`,
      };
    }
    return {
      ok: true,
      message: `Sent ${summary.sent} personalized email(s) via SMTP${summary.skipped ? `, ${summary.skipped} skipped` : ""}${summary.failed ? `, ${summary.failed} failed` : ""}.`,
    };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function runDailyOutreachAction(enrollmentIds?: string[]): Promise<ActionResult> {
  try {
    const auth = await authorize("outreach.manage");
    if (!auth.ok) return auth;
    const summary = await runDailyOutreachBatch({
      actorUserId: auth.user.id,
      senderName: auth.user.name,
      ignoreEnabledFlag: true,
      enrollmentIds,
    });
    revalidatePath("/dashboard/outreach");
    if (summary.failed > 0 && summary.sent === 0) {
      return { ok: false, error: summary.errors[0] || "Could not send outreach emails." };
    }
    return {
      ok: true,
      message: `Daily batch finished: ${summary.sent} SMTP accepted, ${summary.skipped} skipped${summary.failed ? `, ${summary.failed} failed` : ""}.`,
    };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function runFollowUpOutreachAction(
  enrollmentIds?: string[],
  includeNotYetDue = false,
): Promise<ActionResult> {
  try {
    const auth = await authorize("outreach.manage");
    if (!auth.ok) return auth;
    const summary = await runFollowUpOutreachBatch({
      actorUserId: auth.user.id,
      senderName: auth.user.name,
      ignoreEnabledFlag: true,
      enrollmentIds,
      includeNotYetDue,
    });
    revalidatePath("/dashboard/outreach");
    if (summary.failed > 0 && summary.sent === 0) {
      return { ok: false, error: summary.errors[0] || "Could not send follow-up emails." };
    }
    return {
      ok: true,
      message: `Follow-up batch finished: ${summary.sent} SMTP accepted, ${summary.skipped} skipped${summary.failed ? `, ${summary.failed} failed` : ""}.`,
    };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}
