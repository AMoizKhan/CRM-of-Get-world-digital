import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { db } from "@/lib/db";
import { processSheetWebhookEvent, resetSyncStoreForTest } from "@/lib/google-sheets";
import { ROLE_PERMISSIONS } from "@/lib/permissions/catalog";
import {
  renderOutreachTemplate,
  signUnsubscribeToken,
  verifyUnsubscribeToken,
} from "./template";
import {
  processClientUnsubscribe,
  runDailyOutreachBatch,
  runFollowUpOutreachBatch,
  sendOutreachTestEmail,
  setClientsOutreachEligibility,
  updateOutreachEnrollment,
  type MailSenderFn,
} from "@/lib/services/outreach";
import type { CurrentUser } from "@/types/auth";

const TEST_PREFIX = "outreach-e2e-";

describe("Email Outreach Module (Supabase + Follow-ups + Opt-Out + Google Sheets)", () => {
  const createdClientIds: string[] = [];
  const savedOutreachSheetId = process.env.GOOGLE_SHEET_OUTREACH_ID;
  const savedSharedSheetId = process.env.GOOGLE_SPREADSHEET_ID;

  beforeAll(() => {
    delete process.env.GOOGLE_SHEET_OUTREACH_ID;
    delete process.env.GOOGLE_SPREADSHEET_ID;
  });

  const adminActor: CurrentUser = {
    id: "outreach-test-admin",
    name: "Test Owner",
    email: "owner@getworld.digital",
    phone: null,
    designation: "Owner",
    department: "Management",
    status: "ACTIVE",
    roleId: "role-super",
    role: "SUPER_ADMIN",
    permissions: ROLE_PERMISSIONS.SUPER_ADMIN,
    timezone: "Asia/Karachi",
  };

  afterAll(async () => {
    if (savedOutreachSheetId !== undefined) process.env.GOOGLE_SHEET_OUTREACH_ID = savedOutreachSheetId;
    if (savedSharedSheetId !== undefined) process.env.GOOGLE_SPREADSHEET_ID = savedSharedSheetId;
    if (createdClientIds.length > 0) {
      await db.outreachLog.deleteMany({ where: { clientId: { in: createdClientIds } } });
      await db.outreachEnrollment.deleteMany({ where: { clientId: { in: createdClientIds } } });
      await db.client.deleteMany({ where: { id: { in: createdClientIds } } });
    }
    await db.outreachLog.deleteMany({ where: { recipientEmail: { startsWith: TEST_PREFIX } } });
  });

  it("renders placeholders accurately and validates signed unsubscribe tokens", () => {
    const rendered = renderOutreachTemplate(
      "Hi {{client_name}} from {{ company_name }} in {{city}} — {{company_brand}}",
      {
        clientName: "Sara Ali",
        companyName: "Crescent Tech",
        city: "Lahore",
        companyBrand: "GetWorld Digital",
      },
    );
    expect(rendered).toBe("Hi Sara Ali from Crescent Tech in Lahore — GetWorld Digital");

    const token = signUnsubscribeToken("cli_test_99");
    expect(verifyUnsubscribeToken(token)).toBe("cli_test_99");
    expect(verifyUnsubscribeToken(`${token}tampered`)).toBeNull();
  });

  it("runs daily & follow-up outreach, blocks duplicates, respects opt-out/replies, logs sends, and syncs Sheet opt-out/reply", async () => {
    const sentMessages: Array<{ to: string; subject: string; text: string }> = [];
    const fakeMail: MailSenderFn = async (input) => {
      sentMessages.push({ to: input.to, subject: input.subject, text: input.text });
      return { sent: true, messageId: `msg_${sentMessages.length}` };
    };

    const ts = Date.now();
    const [cEligible, cOptedOut, cWillReply, cSheetReply] = await Promise.all([
      db.client.create({
        data: {
          name: "Aisha Khan",
          companyName: "Aisha Designs",
          email: `${TEST_PREFIX}${ts}-1@example.com`,
          type: "COMPANY",
          status: "ACTIVE",
        },
      }),
      db.client.create({
        data: {
          name: "Opted Out User",
          companyName: "NoMail LLC",
          email: `${TEST_PREFIX}${ts}-2@example.com`,
          type: "COMPANY",
          status: "ACTIVE",
        },
      }),
      db.client.create({
        data: {
          name: "Replied Client",
          companyName: "QuickReply Co",
          email: `${TEST_PREFIX}${ts}-3@example.com`,
          type: "COMPANY",
          status: "ACTIVE",
        },
      }),
      db.client.create({
        data: {
          name: "Sheet Synced Client",
          companyName: "SheetOps Ltd",
          email: `${TEST_PREFIX}${ts}-4@example.com`,
          type: "COMPANY",
          status: "ACTIVE",
        },
      }),
    ]);

    createdClientIds.push(cEligible.id, cOptedOut.id, cWillReply.id, cSheetReply.id);

    // 1. Test-send preview email
    const testRes = await sendOutreachTestEmail(
      adminActor,
      {
        type: "DAILY",
        toEmail: `${TEST_PREFIX}${ts}-preview@example.com`,
        clientId: cEligible.id,
        subjectTemplate: "Hello {{client_name}} at {{company_name}}",
        bodyTemplate: "Welcome {{client_name}} from {{company_name}}!",
      },
      fakeMail,
    );
    expect(testRes.ok).toBe(true);
    expect(sentMessages[0].subject).toBe("[TEST] Hello Aisha Khan at Aisha Designs");

    // 2. Enroll clients & opt-out one before sending
    await setClientsOutreachEligibility(
      adminActor,
      [cEligible.id, cOptedOut.id, cWillReply.id, cSheetReply.id],
      true,
    );
    await processClientUnsubscribe(cOptedOut.id);

    const enrollments = await db.outreachEnrollment.findMany({
      where: { clientId: { in: createdClientIds } },
    });
    const enrollmentIds = enrollments.map((e) => e.id);

    // 3. Run Daily batch
    const dailyRun1 = await runDailyOutreachBatch({
      actorUserId: adminActor.id,
      senderName: "Moiz",
      mailSender: fakeMail,
      ignoreEnabledFlag: true,
      enrollmentIds,
    });
    expect(dailyRun1.sent).toBe(3); // cOptedOut is excluded!
    expect(sentMessages.some((m) => m.to === cOptedOut.email)).toBe(false);

    // 4. Duplicate prevention: running again sends 0 duplicates
    const dailyRun2 = await runDailyOutreachBatch({
      actorUserId: adminActor.id,
      senderName: "Moiz",
      mailSender: fakeMail,
      ignoreEnabledFlag: true,
      enrollmentIds,
    });
    expect(dailyRun2.sent).toBe(0);

    // 5. Customize follow-up due date (make due now) & custom template for cEligible BEFORE sending
    const pastDue = new Date(Date.now() - 60_000).toISOString();
    await updateOutreachEnrollment(adminActor, cEligible.id, {
      followUpDueAt: pastDue,
      customFollowUpSubject: "Custom follow-up for {{company_name}}",
      customFollowUpBody: "Hi {{client_name}}, custom follow-up note!",
    });

    // 6. Mark cWillReply as Replied -> must STOP follow-up
    await updateOutreachEnrollment(adminActor, cWillReply.id, {
      followUpDueAt: pastDue,
      replied: true,
    });

    // 7. Google Sheet -> Supabase two-way sync marks cSheetReply as replied=true -> must STOP follow-up
    await updateOutreachEnrollment(adminActor, cSheetReply.id, { followUpDueAt: pastDue });
    resetSyncStoreForTest();
    const sheetEvent = await processSheetWebhookEvent(
      {
        eventId: `evt_outreach_reply_${ts}`,
        sheetKey: "outreach",
        eventType: "edit",
        editedAt: new Date(Date.now() + 60_000).toISOString(),
        records: [
          {
            rowNumber: 2,
            data: {
              clientId: cSheetReply.id,
              clientEmail: cSheetReply.email,
              replied: "true",
            },
          },
        ],
      },
      { persistToDb: true },
    );
    expect(sheetEvent.processed).toBe(1);

    const sheetReplyEnrollment = await db.outreachEnrollment.findUnique({ where: { clientId: cSheetReply.id } });
    expect(sheetReplyEnrollment?.replied).toBe(true);
    expect(sheetReplyEnrollment?.followUpStatus).toBe("STOPPED_REPLIED");

    // 8. Run Follow-Up batch: ONLY cEligible should receive the customized follow-up!
    const followRun1 = await runFollowUpOutreachBatch({
      actorUserId: adminActor.id,
      senderName: "Moiz",
      mailSender: fakeMail,
      ignoreEnabledFlag: true,
      enrollmentIds,
    });
    expect(followRun1.sent).toBe(1);
    const lastSent = sentMessages[sentMessages.length - 1];
    expect(lastSent.to).toBe(cEligible.email);
    expect(lastSent.subject).toBe("Custom follow-up for Aisha Designs");
    expect(lastSent.text).toContain("Hi Aisha Khan, custom follow-up note!");

    // 9. Duplicate prevention on follow-ups too
    const followRun2 = await runFollowUpOutreachBatch({
      actorUserId: adminActor.id,
      senderName: "Moiz",
      mailSender: fakeMail,
      ignoreEnabledFlag: true,
      enrollmentIds,
    });
    expect(followRun2.sent).toBe(0);

    // 10. Delivery logs recorded recipient, status, and send time
    const logs = await db.outreachLog.findMany({
      where: { clientId: cEligible.id },
      orderBy: { sentAt: "asc" },
    });
    expect(logs.map((l) => `${l.campaignType}:${l.status}`)).toEqual([
      "TEST:SENT",
      "DAILY:SENT",
      "FOLLOWUP:SENT",
    ]);
  });
});
