import { NextResponse } from "next/server";
import { authorize } from "@/lib/auth/session";
import {
  runDailyOutreachBatch,
  runFollowUpOutreachBatch,
  sendOutreachTestEmail,
  sendSelectedRecipientsOutreach,
  sendSingleOutreachEmail,
  type OutreachTarget,
} from "@/lib/services/outreach";

export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = await authorize("outreach.manage");
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: 403 });
  }

  try {
    const body = (await request.json()) as {
      mode?: "test" | "single" | "selected" | "daily" | "followup";
      toEmail?: string;
      type?: "DAILY" | "FOLLOWUP";
      clientId?: string;
      leadId?: string;
      target?: OutreachTarget;
      scheduleFollowUp?: boolean;
      subjectTemplate?: string;
      bodyTemplate?: string;
      targets?: OutreachTarget[];
      enrollmentIds?: string[];
      includeNotYetDue?: boolean;
    };

    const mode = body.mode || "selected";

    if (mode === "single") {
      if (!body.target || !body.subjectTemplate || !body.bodyTemplate) {
        return NextResponse.json(
          { ok: false, error: "target, subjectTemplate, and bodyTemplate are required." },
          { status: 400 },
        );
      }
      const res = await sendSingleOutreachEmail(auth.user, {
        target: body.target,
        subjectTemplate: body.subjectTemplate,
        bodyTemplate: body.bodyTemplate,
        scheduleFollowUp: body.scheduleFollowUp,
      });
      return NextResponse.json(res);
    }

    if (mode === "test") {
      if (!body.toEmail || !body.subjectTemplate || !body.bodyTemplate) {
        return NextResponse.json(
          { ok: false, error: "toEmail, subjectTemplate, and bodyTemplate are required for test sends." },
          { status: 400 },
        );
      }
      const res = await sendOutreachTestEmail(auth.user, {
        type: body.type === "FOLLOWUP" ? "FOLLOWUP" : "DAILY",
        toEmail: body.toEmail,
        clientId: body.clientId,
        leadId: body.leadId,
        subjectTemplate: body.subjectTemplate,
        bodyTemplate: body.bodyTemplate,
      });
      return NextResponse.json(res);
    }

    if (mode === "selected") {
      const targets = Array.isArray(body.targets) ? body.targets : [];
      const summary = await sendSelectedRecipientsOutreach(auth.user, targets);
      return NextResponse.json({ ok: summary.failed === 0 || summary.sent > 0, summary });
    }

    if (mode === "followup") {
      const summary = await runFollowUpOutreachBatch({
        actorUserId: auth.user.id,
        senderName: auth.user.name,
        ignoreEnabledFlag: true,
        enrollmentIds: body.enrollmentIds,
        includeNotYetDue: Boolean(body.includeNotYetDue),
      });
      return NextResponse.json({ ok: summary.failed === 0 || summary.sent > 0, summary });
    }

    const summary = await runDailyOutreachBatch({
      actorUserId: auth.user.id,
      senderName: auth.user.name,
      ignoreEnabledFlag: true,
      enrollmentIds: body.enrollmentIds,
    });
    return NextResponse.json({ ok: summary.failed === 0 || summary.sent > 0, summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to send outreach emails.";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
