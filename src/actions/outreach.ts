"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { safeError } from "@/lib/activity";
import type { OutreachCampaignType } from "@/lib/db/types";
import {
  runDailyOutreachBatch,
  runFollowUpOutreachBatch,
  saveOutreachCampaignSettings,
  sendOutreachTestEmail,
  setRecipientsOutreachEligibility,
  updateRecipientOutreachEnrollment,
  type OutreachTarget,
} from "@/lib/services/outreach";
import type { ActionResult } from "@/types/auth";

export async function saveOutreachCampaignAction(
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
): Promise<ActionResult> {
  try {
    const auth = await authorize("outreach.manage");
    if (!auth.ok) return auth;
    await saveOutreachCampaignSettings(auth.user, type, input);
    revalidatePath("/dashboard/outreach");
    return {
      ok: true,
      message: type === "DAILY" ? "Daily email template and schedule saved." : "Follow-up template and schedule saved.",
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
        ? `${res.updated} recipient(s) enabled for outreach.`
        : `${res.updated} recipient(s) paused from outreach.`,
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
    return { ok: true, message: "Outreach recipient updated." };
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

export async function sendTestOutreachAction(input: {
  type: OutreachCampaignType;
  toEmail: string;
  clientId?: string;
  leadId?: string;
  subjectTemplate: string;
  bodyTemplate: string;
}): Promise<ActionResult> {
  try {
    const auth = await authorize("outreach.manage");
    if (!auth.ok) return auth;
    await sendOutreachTestEmail(auth.user, input);
    revalidatePath("/dashboard/outreach");
    return { ok: true, message: `Test email sent to ${input.toEmail.trim()}.` };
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
      message: `Daily outreach finished: ${summary.sent} sent, ${summary.skipped} skipped${summary.failed ? `, ${summary.failed} failed` : ""}.`,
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
      message: `Follow-up outreach finished: ${summary.sent} sent, ${summary.skipped} skipped${summary.failed ? `, ${summary.failed} failed` : ""}.`,
    };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}
