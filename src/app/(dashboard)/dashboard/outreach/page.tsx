import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { OutreachWorkspace } from "@/components/outreach/outreach-workspace";
import { requireUser } from "@/lib/auth/session";
import { canAny } from "@/lib/permissions/access";
import { getOutreachWorkspace } from "@/lib/services/outreach";
import { one } from "@/lib/utils";

export default async function OutreachPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  if (!canAny(user, ["outreach.read", "outreach.manage"])) return <Forbidden />;

  const params = await searchParams;
  const rawTab = one(params.tab);
  const initialTab = rawTab === "followup" || rawTab === "logs" ? rawTab : "daily";
  const data = await getOutreachWorkspace(user);

  const serializeCampaign = (c: typeof data.dailyCampaign) => ({
    id: c.id,
    type: c.type,
    name: c.name,
    enabled: c.enabled,
    subjectTemplate: c.subjectTemplate,
    bodyTemplate: c.bodyTemplate,
    sendTime: c.sendTime,
    timezone: c.timezone,
    dailyLimit: c.dailyLimit,
    followUpDelayDays: c.followUpDelayDays,
    lastRunAt: c.lastRunAt ? c.lastRunAt.toISOString() : null,
  });

  const recipients = [
    ...data.leads.map((l) => ({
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
    })),
    ...data.clients.map((c) => ({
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
    })),
  ];

  return (
    <div>
      <PageHeader
        title="Email Outreach"
        description="Send personalized, GetWorld Digital branded emails & scheduled follow-ups to your Leads and Clients."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Email Outreach" }]}
      />
      <OutreachWorkspace
        initialTab={initialTab}
        dailyCampaign={serializeCampaign(data.dailyCampaign)}
        followUpCampaign={serializeCampaign(data.followUpCampaign)}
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
          followUpDueAt: e.followUpDueAt ? e.followUpDueAt.toISOString() : null,
          followUpStatus: e.followUpStatus,
          followUpSentAt: e.followUpSentAt ? e.followUpSentAt.toISOString() : null,
          customFollowUpSubject: e.customFollowUpSubject,
          customFollowUpBody: e.customFollowUpBody,
          lastError: e.lastError,
          notes: e.notes,
        }))}
        recipients={recipients}
        logs={data.logs.map((l) => ({
          id: l.id,
          recipientEmail: l.recipientEmail,
          recipientName: l.recipientName,
          campaignType: l.campaignType,
          subject: l.subject,
          body: l.body,
          status: l.status,
          error: l.error,
          sentAt: l.sentAt.toISOString(),
        }))}
        senderName={user.name}
        senderEmail={data.branding.email || user.email}
        companyBrand={data.companyBrand}
        branding={data.branding}
        emailAccount={data.emailAccount}
        canManage={data.canManage}
      />
    </div>
  );
}
