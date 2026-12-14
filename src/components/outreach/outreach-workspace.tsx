"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Ban,
  CalendarClock,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  Mail,
  MailCheck,
  MessageSquareCheck,
  Send,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import {
  runDailyOutreachAction,
  runFollowUpOutreachAction,
  saveOutreachCampaignAction,
  sendTestOutreachAction,
  setRecipientsEligibilityAction,
  updateRecipientEnrollmentAction,
} from "@/actions/outreach";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { OUTREACH_PLACEHOLDERS } from "@/lib/outreach/template";

export interface SerializedCampaign {
  id: string;
  type: "DAILY" | "FOLLOWUP";
  name: string;
  enabled: boolean;
  subjectTemplate: string;
  bodyTemplate: string;
  sendTime: string;
  timezone: string;
  dailyLimit: number;
  followUpDelayDays: number;
  lastRunAt: string | null;
}

export interface SerializedRecipient {
  kind: "lead" | "client";
  id: string;
  key: string;
  name: string;
  companyName: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  country: string | null;
  status: string;
}

export interface SerializedEnrollment {
  id: string;
  targetKind: "lead" | "client";
  targetId: string;
  targetKey: string;
  recipientName: string;
  recipientCompany: string | null;
  recipientEmail: string | null;
  eligible: boolean;
  optedOut: boolean;
  optedOutAt: string | null;
  replied: boolean;
  repliedAt: string | null;
  dailyStatus: string;
  dailySentAt: string | null;
  followUpDueAt: string | null;
  followUpStatus: string;
  followUpSentAt: string | null;
  customFollowUpSubject: string | null;
  customFollowUpBody: string | null;
  lastError: string | null;
  notes: string | null;
}

export interface SerializedLog {
  id: string;
  recipientEmail: string;
  recipientName: string;
  campaignType: string;
  subject: string;
  body: string;
  status: string;
  error: string | null;
  sentAt: string;
}

interface EmailAccountSummary {
  configured: boolean;
  host: string | null;
  port: number;
  from: string;
  userMasked: string | null;
}

interface BrandSignatureSummary {
  companyName: string;
  email: string;
  phone: string;
  website: string;
  address: string;
}

function renderRecipientPreview(
  template: string,
  recipient: SerializedRecipient | null,
  senderName: string,
  companyBrand: string,
) {
  const name = recipient?.name || "Alex Morgan";
  const map: Record<string, string> = {
    client_name: name,
    lead_name: name,
    company_name: recipient?.companyName || name || "Acme Corp",
    email: recipient?.email || "alex@acme.example",
    phone: recipient?.phone || "+1 555-0100",
    city: recipient?.city || "Austin",
    country: recipient?.country || "United States",
    sender_name: senderName,
    company_brand: companyBrand,
    unsubscribe_url: "https://www.getworlddigital.com/api/outreach/unsubscribe?token=...",
  };
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, k: string) => map[k.toLowerCase()] ?? "");
}

function fmtDateTime(iso: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString();
}

function toDateInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

function statusPillClass(status: string) {
  switch (status) {
    case "SENT":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
    case "SCHEDULED":
    case "PENDING":
      return "border-indigo-200 bg-indigo-50 text-indigo-700";
    case "STOPPED_REPLIED":
      return "border-sky-200 bg-sky-50 text-sky-700";
    case "OPTED_OUT":
    case "STOPPED_OPTED_OUT":
    case "FAILED":
      return "border-rose-200 bg-rose-50 text-rose-700";
    default:
      return "border-slate-200 bg-slate-100 text-slate-600";
  }
}

const PAGE_SIZE = 25;

export function OutreachWorkspace({
  initialTab,
  dailyCampaign,
  followUpCampaign,
  enrollments,
  recipients,
  logs,
  senderName,
  senderEmail,
  companyBrand,
  branding,
  emailAccount,
  canManage,
}: {
  initialTab: "daily" | "followup" | "logs";
  dailyCampaign: SerializedCampaign;
  followUpCampaign: SerializedCampaign;
  enrollments: SerializedEnrollment[];
  recipients: SerializedRecipient[];
  logs: SerializedLog[];
  senderName: string;
  senderEmail: string;
  companyBrand: string;
  branding: BrandSignatureSummary;
  emailAccount: EmailAccountSummary;
  canManage: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"daily" | "followup" | "logs">(initialTab);
  const [audience, setAudience] = useState<"lead" | "client" | "all">("lead");
  const [page, setPage] = useState(1);
  const [pending, start] = useTransition();

  const [daily, setDaily] = useState(dailyCampaign);
  const [followup, setFollowup] = useState(followUpCampaign);

  const firstWithEmail = recipients.find((r) => r.kind === "lead" && r.email) ?? recipients[0] ?? null;
  const [previewKey, setPreviewKey] = useState(firstWithEmail?.key || "");
  const [testEmail, setTestEmail] = useState(senderEmail);

  const [search, setSearch] = useState("");
  const [onlyWithEmail, setOnlyWithEmail] = useState(true);
  const [logTypeFilter, setLogTypeFilter] = useState("ALL");
  const [logStatusFilter, setLogStatusFilter] = useState("ALL");

  const [editingFollowUp, setEditingFollowUp] = useState<{
    targetKind: "lead" | "client";
    targetId: string;
    name: string;
    dueDate: string;
    subject: string;
    body: string;
  } | null>(null);

  const enrollmentByKey = useMemo(() => {
    const map = new Map<string, SerializedEnrollment>();
    for (const e of enrollments) map.set(e.targetKey, e);
    return map;
  }, [enrollments]);

  const previewRecipient = useMemo(
    () => recipients.find((r) => r.key === previewKey) ?? firstWithEmail,
    [recipients, previewKey, firstWithEmail],
  );

  const leadCount = useMemo(() => recipients.filter((r) => r.kind === "lead").length, [recipients]);
  const clientCount = useMemo(() => recipients.filter((r) => r.kind === "client").length, [recipients]);

  const filteredRecipients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recipients.filter((r) => {
      if (audience !== "all" && r.kind !== audience) return false;
      if (onlyWithEmail && !r.email?.trim()) return false;
      if (!q) return true;
      return [r.name, r.companyName, r.email, r.phone, r.status].some((v) => v?.toLowerCase().includes(q));
    });
  }, [recipients, audience, onlyWithEmail, search]);

  const totalPages = Math.max(1, Math.ceil(filteredRecipients.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRecipients = filteredRecipients.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const previewOptions = useMemo(() => {
    const withEmail = recipients.filter((r) => r.email);
    const list = withEmail.length > 0 ? withEmail : recipients;
    return list.slice(0, 120);
  }, [recipients]);

  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      if (logTypeFilter !== "ALL" && log.campaignType !== logTypeFilter) return false;
      if (logStatusFilter !== "ALL" && log.status !== logStatusFilter) return false;
      return true;
    });
  }, [logs, logTypeFilter, logStatusFilter]);

  const stats = useMemo(() => {
    const eligibleCount = enrollments.filter((e) => e.eligible && !e.optedOut).length;
    const dailySent = enrollments.filter((e) => e.dailyStatus === "SENT").length;
    const followUpDue = enrollments.filter(
      (e) => e.followUpStatus === "SCHEDULED" && !e.optedOut && !e.replied,
    ).length;
    const stoppedOrOptedOut = enrollments.filter((e) => e.optedOut || e.replied).length;
    return { eligibleCount, dailySent, followUpDue, stoppedOrOptedOut };
  }, [enrollments]);

  function insertPlaceholder(target: "daily" | "followup", token: string) {
    if (target === "daily") {
      setDaily((curr) => ({ ...curr, bodyTemplate: `${curr.bodyTemplate}${token}` }));
    } else {
      setFollowup((curr) => ({ ...curr, bodyTemplate: `${curr.bodyTemplate}${token}` }));
    }
  }

  function handleSaveCampaign(type: "DAILY" | "FOLLOWUP") {
    const cfg = type === "DAILY" ? daily : followup;
    start(async () => {
      const res = await saveOutreachCampaignAction(type, {
        enabled: cfg.enabled,
        subjectTemplate: cfg.subjectTemplate,
        bodyTemplate: cfg.bodyTemplate,
        sendTime: cfg.sendTime,
        timezone: cfg.timezone,
        dailyLimit: cfg.dailyLimit,
        followUpDelayDays: cfg.followUpDelayDays,
      });
      if (!res.ok) {
        toastFailure(res, "Could not save outreach settings.");
        return;
      }
      toast.success(res.message || "Saved");
      router.refresh();
    });
  }

  function handleTestSend(type: "DAILY" | "FOLLOWUP") {
    const cfg = type === "DAILY" ? daily : followup;
    start(async () => {
      const res = await sendTestOutreachAction({
        type,
        toEmail: testEmail,
        ...(previewRecipient?.kind === "lead"
          ? { leadId: previewRecipient.id }
          : previewRecipient?.kind === "client"
            ? { clientId: previewRecipient.id }
            : {}),
        subjectTemplate: cfg.subjectTemplate,
        bodyTemplate: cfg.bodyTemplate,
      });
      if (!res.ok) {
        toastFailure(res, "Test send failed.");
        return;
      }
      toast.success(res.message || "Test email sent.");
      router.refresh();
    });
  }

  function handleEnrollBatch(list: SerializedRecipient[]) {
    const targets = list
      .filter((r) => r.email && r.status !== "ARCHIVED" && !enrollmentByKey.get(r.key)?.optedOut)
      .map((r) => ({ kind: r.kind, id: r.id }));
    if (targets.length === 0) {
      toast.error("No eligible recipients with an email address found.");
      return;
    }
    start(async () => {
      const res = await setRecipientsEligibilityAction(targets, true);
      if (!res.ok) {
        toastFailure(res, "Could not enroll recipients.");
        return;
      }
      toast.success(res.message || "Recipients enabled for outreach.");
      router.refresh();
    });
  }

  function handleToggleEligible(r: SerializedRecipient, nextEligible: boolean) {
    start(async () => {
      const res = await setRecipientsEligibilityAction([{ kind: r.kind, id: r.id }], nextEligible);
      if (!res.ok) {
        toastFailure(res, "Could not update eligibility.");
        return;
      }
      toast.success(res.message || "Updated");
      router.refresh();
    });
  }

  function handleUpdateFlags(
    target: { kind: "lead" | "client"; id: string },
    patch: {
      optedOut?: boolean;
      replied?: boolean;
      followUpDueAt?: string | null;
      customFollowUpSubject?: string | null;
      customFollowUpBody?: string | null;
    },
    successMsg: string,
  ) {
    start(async () => {
      const res = await updateRecipientEnrollmentAction(target, patch);
      if (!res.ok) {
        toastFailure(res, "Could not update recipient.");
        return;
      }
      toast.success(successMsg);
      setEditingFollowUp(null);
      router.refresh();
    });
  }

  function handleRunDailyBatch(enrollmentIds?: string[]) {
    start(async () => {
      const res = await runDailyOutreachAction(enrollmentIds);
      if (!res.ok) {
        toastFailure(res, "Daily outreach batch failed.");
        return;
      }
      toast.success(res.message || "Daily batch completed.");
      router.refresh();
    });
  }

  function handleRunFollowUpBatch(enrollmentIds?: string[], includeNotYetDue = false) {
    start(async () => {
      const res = await runFollowUpOutreachAction(enrollmentIds, includeNotYetDue);
      if (!res.ok) {
        toastFailure(res, "Follow-up batch failed.");
        return;
      }
      toast.success(res.message || "Follow-up batch completed.");
      router.refresh();
    });
  }

  const activeCfg = tab === "followup" ? followup : daily;
  const renderedSubject = renderRecipientPreview(activeCfg.subjectTemplate, previewRecipient, senderName, companyBrand);
  const renderedBody = renderRecipientPreview(activeCfg.bodyTemplate, previewRecipient, senderName, companyBrand);

  return (
    <div className="space-y-6">
      {/* Email Account Connection Banner */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${
          emailAccount.configured
            ? "border-emerald-200/80 bg-emerald-50/60 text-emerald-950"
            : "border-amber-200/90 bg-amber-50/70 text-amber-950"
        }`}
      >
        <div className="flex items-center gap-3">
          <div
            className={`flex h-10 w-10 items-center justify-center rounded-xl ${
              emailAccount.configured ? "bg-emerald-600 text-white" : "bg-amber-500 text-white"
            }`}
          >
            <Mail className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold">
              {emailAccount.configured
                ? `Authorized Email Account Connected (${emailAccount.host}:${emailAccount.port})`
                : "Connect Your Authorized Email Account to Send"}
            </p>
            <p className="text-xs opacity-80">
              {emailAccount.configured
                ? `Sending as ${emailAccount.from}${emailAccount.userMasked ? ` · Auth: ${emailAccount.userMasked}` : ""}`
                : "Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, and SMTP_FROM in .env / Vercel."}
            </p>
          </div>
        </div>
        <span className="rounded-full border border-current/20 bg-white/70 px-3 py-1 text-xs font-semibold">
          {leadCount} Leads · {clientCount} Clients
        </span>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Eligible Selected" value={String(stats.eligibleCount)} icon={Users} tone="blue" />
        <SummaryCard label="Daily Emails Sent" value={String(stats.dailySent)} icon={MailCheck} tone="emerald" />
        <SummaryCard label="Follow-Ups Scheduled" value={String(stats.followUpDue)} icon={CalendarClock} tone="indigo" />
        <SummaryCard label="Replied / Opted Out" value={String(stats.stoppedOrOptedOut)} icon={Ban} tone="rose" />
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
        <TabButton active={tab === "daily"} onClick={() => setTab("daily")} icon={Mail} label="Scheduled Daily Emails" />
        <TabButton active={tab === "followup"} onClick={() => setTab("followup")} icon={CalendarClock} label="Follow-Up Emails" />
        <TabButton active={tab === "logs"} onClick={() => setTab("logs")} icon={Clock} label={`Delivery Log (${logs.length})`} />
      </div>

      {/* TAB 1: SCHEDULED DAILY EMAILS */}
      {tab === "daily" ? (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-5">
            <section className="space-y-4 rounded-2xl border border-border bg-white p-5 shadow-sm lg:col-span-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Daily Schedule &amp; Branded Template</h2>
                  <p className="text-xs text-muted">
                    Configure daily sending schedule and personalize emails for all Leads &amp; Clients.
                  </p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={daily.enabled}
                    disabled={!canManage}
                    onChange={(e) => setDaily((curr) => ({ ...curr, enabled: e.target.checked }))}
                    className="h-4 w-4 rounded accent-indigo-600"
                  />
                  {daily.enabled ? "Daily Schedule Active" : "Schedule Paused"}
                </label>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Daily send time">
                  <Input
                    type="time"
                    value={daily.sendTime}
                    disabled={!canManage}
                    onChange={(e) => setDaily((curr) => ({ ...curr, sendTime: e.target.value }))}
                  />
                </Field>
                <Field label="Timezone">
                  <Input
                    value={daily.timezone}
                    disabled={!canManage}
                    onChange={(e) => setDaily((curr) => ({ ...curr, timezone: e.target.value }))}
                  />
                </Field>
                <Field label="Max emails / day">
                  <Input
                    type="number"
                    min={1}
                    max={500}
                    value={daily.dailyLimit}
                    disabled={!canManage}
                    onChange={(e) => setDaily((curr) => ({ ...curr, dailyLimit: Number(e.target.value) || 50 }))}
                  />
                </Field>
              </div>

              <Field label="Email subject template" required>
                <Input
                  value={daily.subjectTemplate}
                  disabled={!canManage}
                  onChange={(e) => setDaily((curr) => ({ ...curr, subjectTemplate: e.target.value }))}
                />
              </Field>

              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium text-slate-700">Email body template</span>
                  <div className="flex flex-wrap gap-1">
                    {OUTREACH_PLACEHOLDERS.map((p) => (
                      <button
                        key={p.token}
                        type="button"
                        disabled={!canManage}
                        onClick={() => insertPlaceholder("daily", p.token)}
                        className="rounded-md border border-indigo-200 bg-indigo-50/70 px-2 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                      >
                        {p.token}
                      </button>
                    ))}
                  </div>
                </div>
                <Textarea
                  rows={8}
                  value={daily.bodyTemplate}
                  disabled={!canManage}
                  onChange={(e) => setDaily((curr) => ({ ...curr, bodyTemplate: e.target.value }))}
                />
              </div>

              {canManage ? (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => handleSaveCampaign("DAILY")}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-white disabled:opacity-60"
                  >
                    <Sparkles className="h-4 w-4" />
                    {pending ? "Saving..." : "Save Daily Settings"}
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => handleRunDailyBatch()}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
                  >
                    <Send className="h-4 w-4" />
                    Send Pending Daily Emails Now
                  </button>
                  {daily.lastRunAt ? (
                    <span className="text-xs text-muted">Last run: {fmtDateTime(daily.lastRunAt)}</span>
                  ) : null}
                </div>
              ) : null}
            </section>

            <PreviewAndTestCard
              title="Live Branded Preview & Test Send"
              options={previewOptions}
              previewKey={previewRecipient?.key || ""}
              onSelectRecipient={setPreviewKey}
              renderedSubject={renderedSubject}
              renderedBody={renderedBody}
              branding={branding}
              testEmail={testEmail}
              onTestEmailChange={setTestEmail}
              onSendTest={() => handleTestSend("DAILY")}
              pending={pending}
              canManage={canManage}
            />
          </div>

          {/* Leads & Clients Selector Table */}
          <section className="rounded-2xl border border-border bg-white p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Eligible Leads &amp; Clients</h2>
                <p className="text-xs text-muted">
                  Select which Leads or Clients receive emails. Click Preview on any row to inspect their personalized branded email before sending.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl border border-border bg-slate-50 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => { setAudience("lead"); setPage(1); }}
                    className={`rounded-lg px-3 py-1 font-semibold ${audience === "lead" ? "bg-white text-primary shadow-xs" : "text-slate-600"}`}
                  >
                    Leads ({leadCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => { setAudience("client"); setPage(1); }}
                    className={`rounded-lg px-3 py-1 font-semibold ${audience === "client" ? "bg-white text-primary shadow-xs" : "text-slate-600"}`}
                  >
                    Clients ({clientCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => { setAudience("all"); setPage(1); }}
                    className={`rounded-lg px-3 py-1 font-semibold ${audience === "all" ? "bg-white text-primary shadow-xs" : "text-slate-600"}`}
                  >
                    All ({recipients.length})
                  </button>
                </div>

                <Input
                  placeholder="Search leads or clients..."
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                  className="h-9 w-52"
                />
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={onlyWithEmail}
                    onChange={(e) => { setOnlyWithEmail(e.target.checked); setPage(1); }}
                    className="h-3.5 w-3.5 rounded accent-indigo-600"
                  />
                  Has email
                </label>
                {canManage ? (
                  <button
                    type="button"
                    disabled={pending || pageRecipients.length === 0}
                    onClick={() => handleEnrollBatch(pageRecipients)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    Select page ({pageRecipients.length})
                  </button>
                ) : null}
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Eligible</th>
                    <th className="px-4 py-3 font-semibold">Recipient</th>
                    <th className="px-4 py-3 font-semibold">Email</th>
                    <th className="px-4 py-3 font-semibold">Phone</th>
                    <th className="px-4 py-3 font-semibold">Outreach Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-white">
                  {pageRecipients.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-sm text-muted">
                        No recipients match your filter.
                      </td>
                    </tr>
                  ) : (
                    pageRecipients.map((recipient) => {
                      const enr = enrollmentByKey.get(recipient.key);
                      const isEligible = Boolean(enr?.eligible && !enr?.optedOut);
                      return (
                        <tr key={recipient.key} className="hover:bg-slate-50/60">
                          <td className="px-4 py-3">
                            <input
                              type="checkbox"
                              checked={isEligible}
                              disabled={!canManage || pending || !recipient.email || Boolean(enr?.optedOut)}
                              onChange={(e) => handleToggleEligible(recipient, e.target.checked)}
                              className="h-4 w-4 rounded accent-indigo-600 disabled:opacity-40"
                            />
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                  recipient.kind === "lead"
                                    ? "bg-amber-50 text-amber-700"
                                    : "bg-indigo-50 text-indigo-700"
                                }`}
                              >
                                {recipient.kind}
                              </span>
                              <p className="font-medium text-slate-900">{recipient.name}</p>
                            </div>
                            <p className="text-xs text-muted">{recipient.companyName || "—"}</p>
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            {recipient.email || <span className="text-xs text-amber-600">No email</span>}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">{recipient.phone || "—"}</td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusPillClass(
                                  enr?.optedOut ? "OPTED_OUT" : enr?.dailyStatus || "NOT_ENROLLED",
                                )}`}
                              >
                                {enr?.optedOut
                                  ? "OPTED OUT"
                                  : (enr?.dailyStatus || "NOT ENROLLED").replaceAll("_", " ")}
                              </span>
                              {enr?.replied ? (
                                <span className="inline-flex rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700">
                                  REPLIED
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPreviewKey(recipient.key)}
                                className="inline-flex items-center gap-1 rounded-lg border border-border bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Eye className="h-3 w-3" />
                                Preview
                              </button>
                              {canManage && enr && isEligible && enr.dailyStatus === "PENDING" ? (
                                <button
                                  type="button"
                                  disabled={pending}
                                  onClick={() => handleRunDailyBatch([enr.id])}
                                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                                >
                                  <Send className="h-3 w-3" />
                                  Send
                                </button>
                              ) : null}
                              {canManage ? (
                                <button
                                  type="button"
                                  disabled={pending}
                                  onClick={() =>
                                    handleUpdateFlags(
                                      { kind: recipient.kind, id: recipient.id },
                                      { optedOut: !enr?.optedOut },
                                      enr?.optedOut ? "Re-subscribed." : "Opted out — emails stopped.",
                                    )
                                  }
                                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                                    enr?.optedOut
                                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                      : "border-rose-200 bg-rose-50 text-rose-700"
                                  }`}
                                >
                                  {enr?.optedOut ? "Re-sub" : "Opt Out"}
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {totalPages > 1 ? (
              <div className="mt-4 flex items-center justify-between text-xs text-muted">
                <span>
                  Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredRecipients.length)} of{" "}
                  {filteredRecipients.length}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-border bg-white px-3 py-1.5 font-medium text-slate-700 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="rounded-lg border border-border bg-white px-3 py-1.5 font-medium text-slate-700 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      ) : null}

      {/* TAB 2: FOLLOW-UP EMAILS */}
      {tab === "followup" ? (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-5">
            <section className="space-y-4 rounded-2xl border border-border bg-white p-5 shadow-sm lg:col-span-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Follow-Up Timing &amp; Default Template</h2>
                  <p className="text-xs text-muted">
                    Configure when follow-ups become due and edit their template. Stops automatically if the recipient replies or unsubscribes.
                  </p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={followup.enabled}
                    disabled={!canManage}
                    onChange={(e) => setFollowup((curr) => ({ ...curr, enabled: e.target.checked }))}
                    className="h-4 w-4 rounded accent-indigo-600"
                  />
                  {followup.enabled ? "Auto Follow-Ups Active" : "Auto Follow-Ups Paused"}
                </label>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Follow-up due after (days)">
                  <Input
                    type="number"
                    min={1}
                    max={90}
                    value={followup.followUpDelayDays}
                    disabled={!canManage}
                    onChange={(e) =>
                      setFollowup((curr) => ({ ...curr, followUpDelayDays: Number(e.target.value) || 3 }))
                    }
                  />
                </Field>
                <Field label="Send time">
                  <Input
                    type="time"
                    value={followup.sendTime}
                    disabled={!canManage}
                    onChange={(e) => setFollowup((curr) => ({ ...curr, sendTime: e.target.value }))}
                  />
                </Field>
                <Field label="Timezone">
                  <Input
                    value={followup.timezone}
                    disabled={!canManage}
                    onChange={(e) => setFollowup((curr) => ({ ...curr, timezone: e.target.value }))}
                  />
                </Field>
              </div>

              <Field label="Default follow-up subject" required>
                <Input
                  value={followup.subjectTemplate}
                  disabled={!canManage}
                  onChange={(e) => setFollowup((curr) => ({ ...curr, subjectTemplate: e.target.value }))}
                />
              </Field>

              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium text-slate-700">Default follow-up body</span>
                  <div className="flex flex-wrap gap-1">
                    {OUTREACH_PLACEHOLDERS.map((p) => (
                      <button
                        key={p.token}
                        type="button"
                        disabled={!canManage}
                        onClick={() => insertPlaceholder("followup", p.token)}
                        className="rounded-md border border-indigo-200 bg-indigo-50/70 px-2 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                      >
                        {p.token}
                      </button>
                    ))}
                  </div>
                </div>
                <Textarea
                  rows={8}
                  value={followup.bodyTemplate}
                  disabled={!canManage}
                  onChange={(e) => setFollowup((curr) => ({ ...curr, bodyTemplate: e.target.value }))}
                />
              </div>

              {canManage ? (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => handleSaveCampaign("FOLLOWUP")}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-white disabled:opacity-60"
                  >
                    <Sparkles className="h-4 w-4" />
                    {pending ? "Saving..." : "Save Follow-Up Settings"}
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => handleRunFollowUpBatch()}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
                  >
                    <Send className="h-4 w-4" />
                    Send Due Follow-Ups Now
                  </button>
                </div>
              ) : null}
            </section>

            <PreviewAndTestCard
              title="Follow-Up Preview & Test Send"
              options={previewOptions}
              previewKey={previewRecipient?.key || ""}
              onSelectRecipient={setPreviewKey}
              renderedSubject={renderedSubject}
              renderedBody={renderedBody}
              branding={branding}
              testEmail={testEmail}
              onTestEmailChange={setTestEmail}
              onSendTest={() => handleTestSend("FOLLOWUP")}
              pending={pending}
              canManage={canManage}
            />
          </div>

          {/* Follow-Up Queue Table */}
          <section className="rounded-2xl border border-border bg-white p-5 shadow-sm">
            <div className="mb-4">
              <h2 className="text-base font-semibold text-slate-900">Follow-Up Queue &amp; Per-Recipient Customization</h2>
              <p className="text-xs text-muted">
                Edit when each follow-up is due and customize its template before sending, or mark Replied / Opted Out to stop follow-ups immediately.
              </p>
            </div>

            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Recipient</th>
                    <th className="px-4 py-3 font-semibold">Initial Email</th>
                    <th className="px-4 py-3 font-semibold">Follow-Up Due</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Template</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-white">
                  {enrollments.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-sm text-muted">
                        No recipients enrolled yet. Select eligible Leads or Clients in the Scheduled Daily Emails tab first.
                      </td>
                    </tr>
                  ) : (
                    enrollments.map((enr) => {
                      const canEditBeforeSend = enr.followUpStatus !== "SENT" && !enr.optedOut;
                      return (
                        <tr key={enr.id} className="hover:bg-slate-50/60">
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-900">{enr.recipientName}</p>
                            <p className="text-xs text-muted">{enr.recipientEmail || "No email"}</p>
                          </td>
                          <td className="px-4 py-3 text-xs text-muted">
                            {enr.dailySentAt ? fmtDateTime(enr.dailySentAt) : enr.dailyStatus}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-700">{fmtDateTime(enr.followUpDueAt)}</td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusPillClass(
                                enr.followUpStatus,
                              )}`}
                            >
                              {enr.followUpStatus.replaceAll("_", " ")}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-muted">
                            {enr.customFollowUpSubject || enr.customFollowUpBody ? (
                              <span className="font-semibold text-primary">Custom template</span>
                            ) : (
                              "Default template"
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {canManage ? (
                              <div className="flex flex-wrap justify-end gap-1.5">
                                {canEditBeforeSend ? (
                                  <button
                                    type="button"
                                    disabled={pending}
                                    onClick={() =>
                                      setEditingFollowUp({
                                        targetKind: enr.targetKind,
                                        targetId: enr.targetId,
                                        name: enr.recipientName,
                                        dueDate: toDateInput(enr.followUpDueAt),
                                        subject: enr.customFollowUpSubject || followup.subjectTemplate,
                                        body: enr.customFollowUpBody || followup.bodyTemplate,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                  >
                                    <Edit3 className="h-3 w-3" />
                                    Edit Due / Template
                                  </button>
                                ) : null}
                                {enr.followUpStatus === "SCHEDULED" && !enr.replied && !enr.optedOut ? (
                                  <button
                                    type="button"
                                    disabled={pending}
                                    onClick={() => handleRunFollowUpBatch([enr.id], true)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                                  >
                                    <Send className="h-3 w-3" />
                                    Send Now
                                  </button>
                                ) : null}
                                {!enr.replied && enr.followUpStatus !== "SENT" ? (
                                  <button
                                    type="button"
                                    disabled={pending}
                                    onClick={() =>
                                      handleUpdateFlags(
                                        { kind: enr.targetKind, id: enr.targetId },
                                        { replied: true },
                                        "Marked replied — follow-up stopped.",
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-700 hover:bg-sky-100"
                                  >
                                    <MessageSquareCheck className="h-3 w-3" />
                                    Replied
                                  </button>
                                ) : null}
                              </div>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : null}

      {/* TAB 3: DELIVERY LOG */}
      {tab === "logs" ? (
        <section className="rounded-2xl border border-border bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Email Delivery Log</h2>
              <p className="text-xs text-muted">
                Every daily, follow-up, and test email showing recipient, status, and send timestamp.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Select
                value={logTypeFilter}
                onChange={(e) => setLogTypeFilter(e.target.value)}
                className="h-9 w-36 text-xs"
              >
                <option value="ALL">All types</option>
                <option value="DAILY">Daily</option>
                <option value="FOLLOWUP">Follow-up</option>
                <option value="TEST">Test</option>
              </Select>
              <Select
                value={logStatusFilter}
                onChange={(e) => setLogStatusFilter(e.target.value)}
                className="h-9 w-36 text-xs"
              >
                <option value="ALL">All statuses</option>
                <option value="SENT">Sent</option>
                <option value="FAILED">Failed</option>
                <option value="SKIPPED">Skipped</option>
              </Select>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Recipient</th>
                  <th className="px-4 py-3 font-semibold">Type</th>
                  <th className="px-4 py-3 font-semibold">Subject</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Sent At</th>
                  <th className="px-4 py-3 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-white">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-muted">
                      No outreach emails logged yet.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{log.recipientName}</p>
                        <p className="text-xs text-muted">{log.recipientEmail}</p>
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold text-slate-700">{log.campaignType}</td>
                      <td className="max-w-xs truncate px-4 py-3 text-slate-800">{log.subject}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusPillClass(
                            log.status,
                          )}`}
                        >
                          {log.status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-muted">{fmtDateTime(log.sentAt)}</td>
                      <td className="max-w-xs truncate px-4 py-3 text-xs text-rose-600">{log.error || "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* Per-Recipient Follow-Up Modal */}
      {editingFollowUp ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl rounded-2xl border border-border bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Customize Follow-Up · {editingFollowUp.name}
                </h3>
                <p className="text-xs text-muted">
                  Set when this follow-up is due and personalize its template before it is sent.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingFollowUp(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-slate-500 hover:bg-slate-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4">
              <Field label="Follow-up due date">
                <Input
                  type="date"
                  value={editingFollowUp.dueDate}
                  onChange={(e) =>
                    setEditingFollowUp((curr) => (curr ? { ...curr, dueDate: e.target.value } : null))
                  }
                />
              </Field>
              <Field label="Follow-up subject">
                <Input
                  value={editingFollowUp.subject}
                  onChange={(e) =>
                    setEditingFollowUp((curr) => (curr ? { ...curr, subject: e.target.value } : null))
                  }
                />
              </Field>
              <Field label="Follow-up body">
                <Textarea
                  rows={7}
                  value={editingFollowUp.body}
                  onChange={(e) =>
                    setEditingFollowUp((curr) => (curr ? { ...curr, body: e.target.value } : null))
                  }
                />
              </Field>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingFollowUp(null)}
                  className="h-10 rounded-xl border border-border bg-white px-4 text-sm font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    handleUpdateFlags(
                      { kind: editingFollowUp.targetKind, id: editingFollowUp.targetId },
                      {
                        followUpDueAt: editingFollowUp.dueDate
                          ? new Date(`${editingFollowUp.dueDate}T09:00:00.000Z`).toISOString()
                          : null,
                        customFollowUpSubject: editingFollowUp.subject,
                        customFollowUpBody: editingFollowUp.body,
                      },
                      "Follow-up schedule and template updated.",
                    )
                  }
                  className="h-10 rounded-xl bg-primary px-5 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {pending ? "Saving..." : "Save Follow-Up"}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PreviewAndTestCard({
  title,
  options,
  previewKey,
  onSelectRecipient,
  renderedSubject,
  renderedBody,
  branding,
  testEmail,
  onTestEmailChange,
  onSendTest,
  pending,
  canManage,
}: {
  title: string;
  options: SerializedRecipient[];
  previewKey: string;
  onSelectRecipient: (key: string) => void;
  renderedSubject: string;
  renderedBody: string;
  branding: BrandSignatureSummary;
  testEmail: string;
  onTestEmailChange: (value: string) => void;
  onSendTest: () => void;
  pending: boolean;
  canManage: boolean;
}) {
  return (
    <section className="flex flex-col justify-between space-y-4 rounded-2xl border border-border bg-white p-5 shadow-sm lg:col-span-2">
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Eye className="h-4 w-4 text-primary" />
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        </div>

        <Field label="Preview with Lead or Client">
          <Select value={previewKey} onChange={(e) => onSelectRecipient(e.target.value)}>
            {options.length === 0 ? <option value="">Sample Recipient (Acme Corp)</option> : null}
            {options.map((r) => (
              <option key={r.key} value={r.key}>
                [{r.kind.toUpperCase()}] {r.name} {r.companyName ? `· ${r.companyName}` : ""}
              </option>
            ))}
          </Select>
        </Field>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white text-xs shadow-xs">
          <div className="sidebar-surface bg-[#10172b] px-4 py-3 text-white">
            <div className="flex items-center gap-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.png?v=3" alt={branding.companyName} className="h-7 w-8 object-contain" />
              <div>
                <p className="text-xs font-bold leading-tight text-white">{branding.companyName}</p>
                <p className="text-[10px] text-slate-300">Digital Growth, Web &amp; Technology Solutions</p>
              </div>
            </div>
          </div>
          <div className="brand-bar h-1 w-full" />
          <div className="p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Subject</p>
            <p className="mt-0.5 font-semibold text-slate-900">{renderedSubject || "—"}</p>
            <hr className="my-3 border-slate-200" />
            <p className="whitespace-pre-wrap leading-relaxed text-slate-700">{renderedBody || "—"}</p>

            <div className="mt-4 rounded-lg border border-slate-200 border-l-4 border-l-primary bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-600">
              <p className="font-bold text-slate-900">{branding.companyName}</p>
              <p>Email: <span className="text-primary">{branding.email}</span></p>
              <p>Phone: {branding.phone}</p>
              <p>Website: <span className="text-primary">{branding.website}</span></p>
              <p>Address: {branding.address}</p>
            </div>
            <p className="mt-2.5 text-center text-[10px] text-slate-400">
              Includes signed one-click unsubscribe link automatically.
            </p>
          </div>
        </div>
      </div>

      {canManage ? (
        <div className="space-y-2 border-t border-border pt-4">
          <Field label="Send test email to">
            <div className="flex gap-2">
              <Input
                type="email"
                value={testEmail}
                onChange={(e) => onTestEmailChange(e.target.value)}
                placeholder="info@getworlddigital.com"
              />
              <button
                type="button"
                disabled={pending || !testEmail.trim()}
                onClick={onSendTest}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-white disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" />
                Test Send
              </button>
            </div>
          </Field>
        </div>
      ) : null}
    </section>
  );
}

function SummaryCard({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  icon: typeof Mail;
  tone: "blue" | "emerald" | "indigo" | "rose";
}) {
  const tones = {
    blue: "border-blue-100 bg-gradient-to-br from-blue-50/80 via-white to-indigo-50/40 text-blue-600",
    emerald: "border-emerald-100 bg-gradient-to-br from-emerald-50/80 via-white to-teal-50/40 text-emerald-600",
    indigo: "border-indigo-100 bg-gradient-to-br from-indigo-50/80 via-white to-violet-50/40 text-indigo-600",
    rose: "border-rose-100 bg-gradient-to-br from-rose-50/80 via-white to-pink-50/40 text-rose-600",
  };
  return (
    <div className={`rounded-2xl border p-4 shadow-sm ${tones[tone]}`}>
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium text-slate-600">{label}</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900">{value}</p>
        </div>
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/80 shadow-xs">
          <Icon className="h-4 w-4" />
        </div>
      </div>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon: Icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof Mail;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-10 items-center gap-2 rounded-xl border px-4 text-sm font-semibold transition ${
        active
          ? "border-primary bg-primary text-white shadow-sm"
          : "border-border bg-white text-slate-700 hover:bg-slate-50"
      }`}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );
}
