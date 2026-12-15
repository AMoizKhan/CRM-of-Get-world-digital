import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { OutreachWorkspace } from "@/components/outreach/outreach-workspace";
import { requireUser } from "@/lib/auth/session";
import { validateOutreachEmail } from "@/lib/outreach/validation";
import { canAny } from "@/lib/permissions/access";
import { getOutreachWorkspace } from "@/lib/services/outreach";
import { one } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function OutreachPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  if (!canAny(user, ["outreach.read", "outreach.manage"])) return <Forbidden />;

  const params = await searchParams;
  const rawTab = one(params.tab);
  const initialTab =
    rawTab === "campaigns" || rawTab === "followup" || rawTab === "daily"
      ? "campaigns"
      : rawTab === "leads" || rawTab === "contacts"
        ? "leads"
        : rawTab === "logs"
          ? "logs"
          : "single";

  const data = await getOutreachWorkspace(user);
  const renderedAtIso = new Date().toISOString();

  const serializeCampaign = (c: typeof data.dailyCampaign) => ({
    id: c.id,
    type: c.type,
    name: c.name,
    enabled: c.enabled,
    paused: c.paused,
    subjectTemplate: c.subjectTemplate,
    bodyTemplate: c.bodyTemplate,
    sendTime: c.sendTime,
    timezone: c.timezone,
    dailyLimit: c.dailyLimit,
    followUpDelayDays: c.followUpDelayDays,
    followUp2DelayDays: c.followUp2DelayDays,
    followUp3DelayDays: c.followUp3DelayDays,
    followUp2Subject: c.followUp2Subject,
    followUp2Body: c.followUp2Body,
    followUp3Subject: c.followUp3Subject,
    followUp3Body: c.followUp3Body,
    lastRunAt: c.lastRunAt ? c.lastRunAt.toISOString() : null,
  });

  // Compute exact duplicate email counts across leads (case-insensitive)
  const leadEmailCounts = new Map<string, number>();
  for (const l of data.leads) {
    const norm = (l.email || "").trim().toLowerCase();
    if (norm) leadEmailCounts.set(norm, (leadEmailCounts.get(norm) || 0) + 1);
  }

  const recipients = [
    ...data.leads.map((l) => {
      const check = validateOutreachEmail(l.email);
      const normEmail = (l.email || "").trim().toLowerCase();
      return {
        kind: "lead" as const,
        id: l.id,
        key: `lead:${l.id}`,
        name: l.name,
        companyName: l.company,
        email: l.email,
        phone: l.phone,
        city: null as string | null,
        country: null as string | null,
        status: l.status,
        source: l.source,
        updatedAt: l.updatedAt ? l.updatedAt.toISOString() : l.createdAt.toISOString(),
        emailValid: check.valid,
        emailInvalidReason: check.valid ? null : check.reason,
        isDuplicateEmail: Boolean(normEmail && (leadEmailCounts.get(normEmail) || 0) > 1),
      };
    }),
    ...data.clients.map((c) => {
      const check = validateOutreachEmail(c.email);
      const isArchived = c.status === "ARCHIVED";
      return {
        kind: "client" as const,
        id: c.id,
        key: `client:${c.id}`,
        name: c.name,
        companyName: c.companyName,
        email: c.email,
        phone: c.phone,
        city: c.city,
        country: c.country,
        status: c.status,
        source: "CLIENT",
        updatedAt: c.updatedAt ? c.updatedAt.toISOString() : c.createdAt.toISOString(),
        emailValid: !isArchived && check.valid,
        emailInvalidReason: isArchived ? "Archived client" : check.valid ? null : check.reason,
        isDuplicateEmail: false,
      };
    }),
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Email Outreach"
        description="Compose single personalized emails, run scheduled automated campaigns, manage leads, and monitor real SMTP delivery."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Email Outreach" }]}
      />
      <OutreachWorkspace
        initialTab={initialTab}
        renderedAtIso={renderedAtIso}
        dailyCampaign={serializeCampaign(data.dailyCampaign)}
        followUpCampaign={serializeCampaign(data.followUpCampaign)}
        automation={data.automation}
        enrollments={data.enrollments.map((e) => ({
          id: e.id,
          targetKind: e.leadId ? ("lead" as const) : ("client" as const),
          targetId: e.leadId || e.clientId || "",
          targetKey: e.leadId ? `lead:${e.leadId}` : `client:${e.clientId || ""}`,
          recipientName: e.lead?.name || e.client?.name || "Unknown",
          recipientCompany: e.lead?.company || e.client?.companyName || null,
          recipientEmail: e.lead?.email || e.client?.email || null,
          eligible: e.eligible,
          optedOut: e.optedOut,
          optedOutAt: e.optedOutAt ? e.optedOutAt.toISOString() : null,
          replied: e.replied,
          repliedAt: e.repliedAt ? e.repliedAt.toISOString() : null,
          dailyStatus: e.dailyStatus,
          dailySentAt: e.dailySentAt ? e.dailySentAt.toISOString() : null,
          deliveryStatus: e.deliveryStatus,
          followUpStep: e.followUpStep ?? 0,
          retryCount: e.retryCount ?? 0,
          followUpDueAt: e.followUpDueAt ? e.followUpDueAt.toISOString() : null,
          followUpStatus: e.followUpStatus,
          followUpSentAt: e.followUpSentAt ? e.followUpSentAt.toISOString() : null,
          customFollowUpSubject: e.customFollowUpSubject,
          customFollowUpBody: e.customFollowUpBody,
          lastError: e.lastError,
          notes: e.notes,
          updatedAt: e.updatedAt.toISOString(),
        }))}
        recipients={recipients}
        logs={data.logs.map((l) => ({
          id: l.id,
          recipientEmail: l.recipientEmail,
          recipientName: l.recipientName,
          campaignType: l.campaignType,
          followUpStep: l.followUpStep ?? null,
          subject: l.subject,
          body: l.body,
          status: l.status,
          messageId: l.messageId,
          smtpResponse: l.smtpResponse,
          error: l.error,
          sentAt: l.sentAt.toISOString(),
        }))}
        senderName={user.name}
        senderEmail={data.branding.email || user.email}
        companyBrand={data.companyBrand}
        branding={data.branding}
        emailAccount={data.emailAccount}
        canManage={data.canManage}
        canImportLeads={data.canImportLeads}
      />
    </div>
  );
}
