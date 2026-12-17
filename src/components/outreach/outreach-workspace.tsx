"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  Edit3,
  Eye,
  Loader2,
  Mail,
  MailCheck,
  Pause,
  Play,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  X,
  XCircle,
} from "lucide-react";
import {
  confirmDeliveryAction,
  runFollowUpOutreachAction,
  saveOutreachCampaignAction,
  sendSelectedRecipientsAction,
  sendSingleEmailAction,
  sendTestOutreachAction,
  setOutreachAutomationAction,
  setRecipientsEligibilityAction,
  syncEligibleQueueAction,
  testSmtpConnectionAction,
  updateRecipientEnrollmentAction,
} from "@/actions/outreach";
import { BrandedEmailPreviewCard, type PreviewBranding } from "@/components/outreach/email-preview-card";
import { SheetRefreshButton } from "@/components/layout/sheet-refresh-button";
import { LeadsDirectoryTab, type EnrichedLeadRow } from "@/components/outreach/leads-directory-tab";
import { toast } from "@/components/ui/toaster";
import type { EmailAccountStatus } from "@/lib/email";
import type { OutreachDeliveryStatus } from "@/lib/db/types";
import {
  DEFAULT_FOLLOWUP_2_BODY,
  DEFAULT_FOLLOWUP_2_SUBJECT,
  DEFAULT_FOLLOWUP_3_BODY,
  DEFAULT_FOLLOWUP_3_SUBJECT,
  OUTREACH_PLACEHOLDERS,
  renderOutreachTemplate,
} from "@/lib/outreach/template";
import type { AutomationStatus } from "@/lib/services/outreach";

interface CampaignDTO {
  id: string;
  type: "DAILY" | "FOLLOWUP";
  name: string;
  enabled: boolean;
  paused: boolean;
  subjectTemplate: string;
  bodyTemplate: string;
  sendTime: string;
  timezone: string;
  dailyLimit: number;
  followUpDelayDays: number;
  followUp2DelayDays: number;
  followUp3DelayDays: number;
  followUp2Subject: string | null;
  followUp2Body: string | null;
  followUp3Subject: string | null;
  followUp3Body: string | null;
  lastRunAt: string | null;
}

interface AutomationStatsDTO {
  status: AutomationStatus;
  enabled: boolean;
  paused: boolean;
  dailyLimit: number;
  sendTime: string;
  timezone: string;
  sentToday: number;
  remainingToday: number;
  nextScheduledRunIso: string;
  lastRunAtIso: string | null;
  totalValidContacts: number;
  excludedInvalidCount: number;
  contactedCount: number;
  pendingCount: number;
  processingCount: number;
  smtpAcceptedCount: number;
  deliveredCount: number;
  failedCount: number;
  repliedCount: number;
  unsubscribedCount: number;
  followUpsScheduledCount: number;
  progressPct: number;
}

interface EnrollmentDTO {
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
  deliveryStatus: OutreachDeliveryStatus;
  followUpStep: number;
  retryCount: number;
  followUpDueAt: string | null;
  followUpStatus: string;
  followUpSentAt: string | null;
  customFollowUpSubject: string | null;
  customFollowUpBody: string | null;
  lastError: string | null;
  notes: string | null;
  updatedAt: string;
}

interface RecipientDTO {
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
  source: string;
  updatedAt: string;
  emailValid: boolean;
  emailInvalidReason: string | null;
  isDuplicateEmail: boolean;
}

interface LogDTO {
  id: string;
  recipientEmail: string;
  recipientName: string;
  campaignType: "DAILY" | "FOLLOWUP" | "TEST";
  followUpStep: number | null;
  subject: string;
  body: string;
  status: string;
  messageId: string | null;
  smtpResponse: string | null;
  error: string | null;
  sentAt: string;
}

export interface OutreachWorkspaceProps {
  initialTab: "single" | "campaigns" | "leads" | "logs";
  renderedAtIso: string;
  dailyCampaign: CampaignDTO;
  followUpCampaign: CampaignDTO;
  automation: AutomationStatsDTO;
  enrollments: EnrollmentDTO[];
  recipients: RecipientDTO[];
  logs: LogDTO[];
  senderName: string;
  senderEmail: string;
  companyBrand: string;
  branding: PreviewBranding;
  emailAccount: EmailAccountStatus;
  canManage: boolean;
  canImportLeads: boolean;
}

const TIMEZONES = [
  { value: "America/New_York", label: "US Eastern (New York)" },
  { value: "America/Chicago", label: "US Central (Chicago)" },
  { value: "America/Denver", label: "US Mountain (Denver)" },
  { value: "America/Los_Angeles", label: "US Pacific (Los Angeles)" },
  { value: "Asia/Karachi", label: "Pakistan (Karachi)" },
  { value: "Europe/London", label: "United Kingdom (London)" },
  { value: "Asia/Dubai", label: "United Arab Emirates (Dubai)" },
  { value: "UTC", label: "UTC" },
];

function fmtDateTime(iso: string | null, timeZone?: string) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    ...(timeZone ? { timeZone } : {}),
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtDateInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function deliveryBadge(status: string) {
  switch (status) {
    case "DELIVERED":
      return { label: "Delivered", cls: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" };
    case "SMTP_ACCEPTED":
    case "SENT":
      return { label: "SMTP Accepted", cls: "bg-blue-50 text-blue-700 ring-1 ring-blue-200" };
    case "PROCESSING":
      return { label: "Processing", cls: "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200" };
    case "REPLIED":
      return { label: "Replied", cls: "bg-teal-50 text-teal-700 ring-1 ring-teal-200" };
    case "UNSUBSCRIBED":
    case "OPTED_OUT":
      return { label: "Unsubscribed", cls: "bg-amber-50 text-amber-800 ring-1 ring-amber-200" };
    case "FAILED":
      return { label: "Failed / Bounced", cls: "bg-rose-50 text-rose-700 ring-1 ring-rose-200" };
    case "SKIPPED":
      return { label: "Skipped", cls: "bg-slate-100 text-slate-600 ring-1 ring-slate-200" };
    default:
      return { label: "Pending", cls: "bg-slate-100 text-slate-700 ring-1 ring-slate-200" };
  }
}

export function OutreachWorkspace({
  initialTab,
  renderedAtIso,
  dailyCampaign,
  followUpCampaign,
  automation,
  enrollments,
  recipients,
  logs,
  senderName,
  senderEmail,
  companyBrand,
  branding,
  emailAccount,
  canManage,
  canImportLeads,
}: OutreachWorkspaceProps) {
  const router = useRouter();
  const renderedAtMs = useMemo(() => new Date(renderedAtIso).getTime(), [renderedAtIso]);
  const [isPending, startTransition] = useTransition();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [tab, setTab] = useState<"single" | "campaigns" | "leads" | "logs">(initialTab);
  const [campaignSection, setCampaignSection] = useState<"daily" | "followup">("daily");
  const [logsView, setLogsView] = useState<"logs" | "suppression">("logs");

  // SMTP Live Verification State
  const [smtpCheck, setSmtpCheck] = useState<{ state: "idle" | "ok" | "error"; text?: string }>({
    state: "idle",
  });

  // MODE 1: Single Email Composer State
  const firstValidLead = useMemo(
    () => recipients.find((r) => r.kind === "lead" && r.emailValid) || recipients.find((r) => r.emailValid) || recipients[0] || null,
    [recipients],
  );
  const [singleSearch, setSingleSearch] = useState("");
  const [singleTargetKey, setSingleTargetKey] = useState<string>(firstValidLead?.key || "");
  const [singleSubject, setSingleSubject] = useState(dailyCampaign.subjectTemplate);
  const [singleBody, setSingleBody] = useState(dailyCampaign.bodyTemplate);
  const [singleScheduleFollowUp, setSingleScheduleFollowUp] = useState(true);
  const [singleTestEmail, setSingleTestEmail] = useState(senderEmail || branding.email);
  const [singleLastSent, setSingleLastSent] = useState<{
    kind: "sent" | "test";
    to: string;
    messageId: string;
    response: string;
  } | null>(null);

  // MODE 2: Automated Campaigns State
  const [dailyForm, setDailyForm] = useState({
    enabled: dailyCampaign.enabled,
    sendTime: dailyCampaign.sendTime,
    timezone: dailyCampaign.timezone,
    dailyLimit: dailyCampaign.dailyLimit,
    subjectTemplate: dailyCampaign.subjectTemplate,
    bodyTemplate: dailyCampaign.bodyTemplate,
  });

  const [followUpStage, setFollowUpStage] = useState<1 | 2 | 3>(1);
  const [followForm, setFollowForm] = useState({
    enabled: followUpCampaign.enabled,
    followUpDelayDays: followUpCampaign.followUpDelayDays || 3,
    followUp2DelayDays: followUpCampaign.followUp2DelayDays || 5,
    followUp3DelayDays: followUpCampaign.followUp3DelayDays || 7,
    subjectTemplate: followUpCampaign.subjectTemplate,
    bodyTemplate: followUpCampaign.bodyTemplate,
    followUp2Subject: followUpCampaign.followUp2Subject || DEFAULT_FOLLOWUP_2_SUBJECT,
    followUp2Body: followUpCampaign.followUp2Body || DEFAULT_FOLLOWUP_2_BODY,
    followUp3Subject: followUpCampaign.followUp3Subject || DEFAULT_FOLLOWUP_3_SUBJECT,
    followUp3Body: followUpCampaign.followUp3Body || DEFAULT_FOLLOWUP_3_BODY,
  });

  const [campaignPreviewSearch, setCampaignPreviewSearch] = useState("");
  const [campaignPreviewKey, setCampaignPreviewKey] = useState<string>(firstValidLead?.key || "");
  const [campaignTestEmail, setCampaignTestEmail] = useState(senderEmail || branding.email);

  // Logs Filter & Modals
  const [logFilter, setLogFilter] = useState<string>("ALL");
  const [viewingLog, setViewingLog] = useState<LogDTO | null>(null);
  const [editingEnrollment, setEditingEnrollment] = useState<{
    targetKind: "lead" | "client";
    targetId: string;
    name: string;
    email: string;
    dueAt: string;
    subject: string;
    body: string;
  } | null>(null);

  // Confirmation Modals (Single + Bulk)
  const [confirmModal, setConfirmModal] = useState<
    | null
    | { mode: "send_single"; recipient: RecipientDTO; renderedSubject: string }
    | { mode: "start_campaign"; eligibleNow: number }
    | { mode: "send_selected"; targets: Array<{ kind: "lead" | "client"; id: string; name: string; email: string }> }
  >(null);

  // Maps & Consistent Derived Metrics
  const enrollmentMap = useMemo(() => {
    const map = new Map<string, EnrollmentDTO>();
    for (const e of enrollments) map.set(e.targetKey, e);
    return map;
  }, [enrollments]);

  const enrichedRows: EnrichedLeadRow[] = useMemo(() => {
    return recipients.map((r) => {
      const enr = enrollmentMap.get(r.key) || null;
      const lastActivityIso =
        enr?.followUpSentAt || enr?.dailySentAt || enr?.updatedAt || r.updatedAt;

      let eligibilityKey: EnrichedLeadRow["eligibilityKey"] = "ELIGIBLE";
      let eligibilityLabel = "Eligible";

      if (enr?.optedOut || enr?.deliveryStatus === "UNSUBSCRIBED") {
        eligibilityKey = "SUPPRESSED";
        eligibilityLabel = "Unsubscribed";
      } else if (!r.emailValid) {
        eligibilityKey = "EXCLUDED";
        eligibilityLabel = "Excluded (Invalid)";
      } else if (enr?.replied || enr?.deliveryStatus === "REPLIED") {
        eligibilityKey = "REPLIED";
        eligibilityLabel = "Replied";
      } else if (enr?.deliveryStatus === "FAILED" || enr?.dailyStatus === "FAILED") {
        eligibilityKey = "FAILED";
        eligibilityLabel = "Failed";
      } else if (enr?.deliveryStatus === "DELIVERED") {
        eligibilityKey = "CONTACTED";
        eligibilityLabel = "Delivered";
      } else if (enr?.deliveryStatus === "SMTP_ACCEPTED" || enr?.dailyStatus === "SENT") {
        eligibilityKey = "CONTACTED";
        eligibilityLabel = "SMTP Accepted";
      } else if (enr && !enr.eligible) {
        eligibilityKey = "EXCLUDED";
        eligibilityLabel = "Paused";
      } else if (enr?.eligible) {
        eligibilityKey = "ELIGIBLE";
        eligibilityLabel = "Queued";
      }

      return {
        kind: r.kind,
        id: r.id,
        key: r.key,
        name: r.name,
        companyName: r.companyName,
        email: r.email,
        phone: r.phone,
        status: r.status,
        source: r.source,
        lastActivityIso,
        emailValid: r.emailValid,
        emailInvalidReason: r.emailInvalidReason,
        isDuplicateEmail: r.isDuplicateEmail,
        eligibilityLabel,
        eligibilityKey,
        optedOut: Boolean(enr?.optedOut),
        replied: Boolean(enr?.replied),
        lastError: enr?.lastError || null,
        followUpStep: enr?.followUpStep || 0,
        followUpStatus: enr?.followUpStatus || "NOT_SCHEDULED",
      };
    });
  }, [recipients, enrollmentMap]);

  // Exact reconciled lead & delivery metrics
  const metrics = useMemo(() => {
    const leadsOnly = enrichedRows.filter((r) => r.kind === "lead");
    const totalLeads = leadsOnly.length;
    const eligibleLeads = leadsOnly.filter((r) => r.eligibilityKey === "ELIGIBLE").length;
    const contactedLeads = leadsOnly.filter((r) => r.eligibilityKey === "CONTACTED" || r.eligibilityKey === "REPLIED").length;
    const invalidLeads = leadsOnly.filter((r) => !r.emailValid).length;
    const duplicateLeads = leadsOnly.filter((r) => r.isDuplicateEmail).length;
    const suppressedRows = enrollments.filter((e) => e.optedOut || e.deliveryStatus === "UNSUBSCRIBED");

    const acceptedLogs = logs.filter((l) => l.campaignType !== "TEST" && (l.status === "SMTP_ACCEPTED" || l.status === "SENT")).length;
    const deliveredLogs = logs.filter((l) => l.campaignType !== "TEST" && l.status === "DELIVERED").length;
    const failedLogs = logs.filter((l) => l.status === "FAILED").length;
    const repliedTotal = enrollments.filter((e) => e.replied).length;

    return {
      totalLeads,
      eligibleLeads,
      contactedLeads,
      invalidLeads,
      duplicateLeads,
      suppressedCount: suppressedRows.length,
      suppressedRows,
      acceptedLogs,
      deliveredLogs,
      failedLogs,
      repliedTotal,
    };
  }, [enrichedRows, enrollments, logs]);

  // Single Email Computed Context
  const singleRecipient = useMemo(
    () => recipients.find((r) => r.key === singleTargetKey) || firstValidLead,
    [recipients, singleTargetKey, firstValidLead],
  );
  const singleEnrollment = singleRecipient ? enrollmentMap.get(singleRecipient.key) || null : null;
  const singleCanSend = Boolean(
    canManage &&
      emailAccount.configured &&
      singleRecipient &&
      singleRecipient.emailValid &&
      !singleEnrollment?.optedOut &&
      singleSubject.trim() &&
      singleBody.trim(),
  );

  const singleFilteredOptions = useMemo(() => {
    const q = singleSearch.trim().toLowerCase();
    return recipients.filter((r) => {
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        (r.companyName || "").toLowerCase().includes(q) ||
        (r.email || "").toLowerCase().includes(q) ||
        (r.phone || "").toLowerCase().includes(q)
      );
    });
  }, [recipients, singleSearch]);

  const campaignPreviewOptions = useMemo(() => {
    const q = campaignPreviewSearch.trim().toLowerCase();
    return recipients.filter((r) => {
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        (r.companyName || "").toLowerCase().includes(q) ||
        (r.email || "").toLowerCase().includes(q)
      );
    });
  }, [recipients, campaignPreviewSearch]);

  const singleCtx = useMemo(
    () => ({
      clientName: singleRecipient?.name || "Recipient",
      companyName: singleRecipient?.companyName || singleRecipient?.name || "Company",
      email: singleRecipient?.email || "",
      phone: singleRecipient?.phone || "",
      city: singleRecipient?.city || "",
      country: singleRecipient?.country || "",
      senderName,
      companyBrand,
    }),
    [singleRecipient, senderName, companyBrand],
  );

  const renderedSingleSubject = renderOutreachTemplate(singleSubject, singleCtx);
  const renderedSingleBody = renderOutreachTemplate(singleBody, singleCtx);

  // Campaign Preview Context
  const campaignPreviewRecipient = useMemo(
    () => recipients.find((r) => r.key === campaignPreviewKey) || firstValidLead,
    [recipients, campaignPreviewKey, firstValidLead],
  );
  const campaignCtx = useMemo(
    () => ({
      clientName: campaignPreviewRecipient?.name || "Alex Morgan",
      companyName: campaignPreviewRecipient?.companyName || campaignPreviewRecipient?.name || "Acme Corp",
      email: campaignPreviewRecipient?.email || "alex@company.com",
      phone: campaignPreviewRecipient?.phone || "",
      city: campaignPreviewRecipient?.city || "",
      country: campaignPreviewRecipient?.country || "",
      senderName,
      companyBrand,
    }),
    [campaignPreviewRecipient, senderName, companyBrand],
  );

  const activeFollowSubject =
    followUpStage === 1
      ? followForm.subjectTemplate
      : followUpStage === 2
        ? followForm.followUp2Subject
        : followForm.followUp3Subject;
  const activeFollowBody =
    followUpStage === 1
      ? followForm.bodyTemplate
      : followUpStage === 2
        ? followForm.followUp2Body
        : followForm.followUp3Body;

  const scheduledFollowUps = useMemo(
    () =>
      enrollments
        .filter((e) => e.followUpStatus === "SCHEDULED" && !e.optedOut && !e.replied)
        .sort((a, b) => {
          const da = a.followUpDueAt ? new Date(a.followUpDueAt).getTime() : Number.MAX_SAFE_INTEGER;
          const db = b.followUpDueAt ? new Date(b.followUpDueAt).getTime() : Number.MAX_SAFE_INTEGER;
          return da - db;
        }),
    [enrollments],
  );

  const filteredLogs = useMemo(() => {
    if (logFilter === "ALL") return logs;
    if (logFilter === "TEST") return logs.filter((l) => l.campaignType === "TEST");
    if (logFilter === "SMTP_ACCEPTED") {
      return logs.filter((l) => l.status === "SMTP_ACCEPTED" || l.status === "SENT");
    }
    return logs.filter((l) => l.status === logFilter);
  }, [logs, logFilter]);

  function runAction(key: string, fn: () => Promise<void>) {
    setBusyKey(key);
    startTransition(async () => {
      try {
        await fn();
      } finally {
        setBusyKey(null);
      }
    });
  }

  function handleTestSmtp() {
    runAction("smtp", async () => {
      const res = await testSmtpConnectionAction();
      if (res.ok) {
        setSmtpCheck({ state: "ok", text: res.message || "SMTP connected." });
        toast.success(res.message || "SMTP verified.");
      } else {
        setSmtpCheck({ state: "error", text: res.error });
        toast.error(res.error);
      }
    });
  }

  function handleAutomation(action: "enable" | "disable" | "start" | "pause" | "resume", runImmediateBatch = false) {
    runAction(`auto:${action}`, async () => {
      const res = await setOutreachAutomationAction(action, { runImmediateBatch });
      if (res.ok) {
        toast.success(res.message || "Campaign status updated.");
        setDailyForm((p) => ({ ...p, enabled: action !== "disable" }));
        setFollowForm((p) => ({ ...p, enabled: action !== "disable" }));
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  }

  function handleSyncQueue() {
    runAction("sync", async () => {
      const res = await syncEligibleQueueAction();
      if (res.ok) {
        toast.success(res.message || "Queue synced.");
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  }

  function handleSendTest(params: {
    type: "DAILY" | "FOLLOWUP";
    toEmail: string;
    recipient: RecipientDTO | null;
    subjectTemplate: string;
    bodyTemplate: string;
    isSingleMode?: boolean;
  }) {
    runAction(`test:${params.type}`, async () => {
      const res = await sendTestOutreachAction({
        type: params.type,
        toEmail: params.toEmail,
        clientId: params.recipient?.kind === "client" ? params.recipient.id : undefined,
        leadId: params.recipient?.kind === "lead" ? params.recipient.id : undefined,
        subjectTemplate: params.subjectTemplate,
        bodyTemplate: params.bodyTemplate,
      });
      if (res.ok) {
        toast.success(res.message || "Test email accepted by SMTP.");
        if (params.isSingleMode && res.data) {
          setSingleLastSent({
            kind: "test",
            to: params.toEmail.trim(),
            messageId: res.data.messageId,
            response: res.data.smtpResponse,
          });
        }
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  }

  function handleSaveDailyCampaign() {
    runAction("save-daily", async () => {
      const res = await saveOutreachCampaignAction("DAILY", {
        enabled: dailyForm.enabled,
        sendTime: dailyForm.sendTime,
        timezone: dailyForm.timezone,
        dailyLimit: dailyForm.dailyLimit,
        followUpDelayDays: followForm.followUpDelayDays,
        followUp2DelayDays: followForm.followUp2DelayDays,
        followUp3DelayDays: followForm.followUp3DelayDays,
        subjectTemplate: dailyForm.subjectTemplate,
        bodyTemplate: dailyForm.bodyTemplate,
      });
      if (res.ok) {
        toast.success(res.message || "Campaign settings saved.");
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  }

  function handleSaveFollowUpSequence() {
    runAction("save-followup", async () => {
      const res = await saveOutreachCampaignAction("FOLLOWUP", {
        enabled: followForm.enabled,
        sendTime: dailyForm.sendTime,
        timezone: dailyForm.timezone,
        dailyLimit: dailyForm.dailyLimit,
        followUpDelayDays: followForm.followUpDelayDays,
        followUp2DelayDays: followForm.followUp2DelayDays,
        followUp3DelayDays: followForm.followUp3DelayDays,
        subjectTemplate: followForm.subjectTemplate,
        bodyTemplate: followForm.bodyTemplate,
        followUp2Subject: followForm.followUp2Subject,
        followUp2Body: followForm.followUp2Body,
        followUp3Subject: followForm.followUp3Subject,
        followUp3Body: followForm.followUp3Body,
      });
      if (res.ok) {
        toast.success(res.message || "Follow-up sequence saved.");
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  }

  function openBulkSendModal(keys: string[]) {
    const targets = keys
      .map((k) => recipients.find((r) => r.key === k))
      .filter((r): r is RecipientDTO => Boolean(r && r.emailValid && !enrollmentMap.get(r.key)?.optedOut))
      .map((r) => ({ kind: r.kind, id: r.id, name: r.name, email: r.email || "" }));

    if (!targets.length) {
      toast.error("Select at least one eligible contact with a valid email address.");
      return;
    }
    setConfirmModal({ mode: "send_selected", targets });
  }

  function executeConfirmedAction() {
    if (!confirmModal) return;
    const modal = confirmModal;
    setConfirmModal(null);

    if (modal.mode === "send_single") {
      runAction("send-single", async () => {
        const res = await sendSingleEmailAction({
          target: { kind: modal.recipient.kind, id: modal.recipient.id },
          subjectTemplate: singleSubject,
          bodyTemplate: singleBody,
          scheduleFollowUp: singleScheduleFollowUp,
        });
        if (res.ok) {
          toast.success(res.message || "Email accepted by SMTP.");
          if (res.data) {
            setSingleLastSent({
              kind: "sent",
              to: res.data.recipientEmail,
              messageId: res.data.messageId,
              response: res.data.smtpResponse,
            });
          }
          router.refresh();
        } else {
          toast.error(res.error);
        }
      });
      return;
    }

    if (modal.mode === "start_campaign") {
      handleAutomation("start", true);
      return;
    }

    runAction("send-selected", async () => {
      const res = await sendSelectedRecipientsAction(
        modal.targets.map((t) => ({ kind: t.kind, id: t.id })),
      );
      if (res.ok) {
        toast.success(res.message || "Campaign emails sent.");
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  }

  function handleBulkEligibility(keys: string[], eligible: boolean) {
    const targets = keys
      .map((k) => recipients.find((r) => r.key === k))
      .filter((r): r is RecipientDTO => Boolean(r))
      .map((r) => ({ kind: r.kind, id: r.id }));
    if (!targets.length) return;
    runAction(`elig:${eligible}`, async () => {
      const res = await setRecipientsEligibilityAction(targets, eligible);
      if (res.ok) {
        toast.success(res.message || "Updated.");
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  }

  function handleQuickStatus(
    target: { kind: "lead" | "client"; id: string },
    patch: { replied?: boolean; optedOut?: boolean },
  ) {
    runAction(`status:${target.id}`, async () => {
      const res = await updateRecipientEnrollmentAction(target, patch);
      if (res.ok) {
        toast.success(res.message || "Status updated.");
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  }

  function handleSavePerRecipientFollowUp() {
    if (!editingEnrollment) return;
    const item = editingEnrollment;
    runAction("edit-followup", async () => {
      const res = await updateRecipientEnrollmentAction(
        { kind: item.targetKind, id: item.targetId },
        {
          followUpDueAt: item.dueAt ? new Date(item.dueAt).toISOString() : null,
          customFollowUpSubject: item.subject,
          customFollowUpBody: item.body,
        },
      );
      if (res.ok) {
        toast.success("Custom follow-up updated.");
        setEditingEnrollment(null);
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  }

  function handleSendDueFollowUps(enrollmentIds?: string[], includeNotYetDue = false) {
    runAction("run-followup", async () => {
      const res = await runFollowUpOutreachAction(enrollmentIds, includeNotYetDue);
      if (res.ok) {
        toast.success(res.message || "Follow-up batch completed.");
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  }

  function handleConfirmDelivered(logId: string) {
    runAction(`delivered:${logId}`, async () => {
      const res = await confirmDeliveryAction(logId);
      if (res.ok) {
        toast.success("Marked as confirmed delivered.");
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  }

  const isActive = automation.status === "ACTIVE";
  const isPaused = automation.status === "PAUSED";
  const eligibleSendableNow = Math.min(automation.pendingCount, automation.remainingToday);

  return (
    <div className="space-y-5">
      {/* 1. COMPACT STATUS & SMTP CONTROL BAR (No oversized banner) */}
      <section className="rounded-2xl border border-slate-200/90 bg-white px-5 py-4 shadow-2xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                isActive
                  ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                  : isPaused
                    ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
                    : "bg-slate-100 text-slate-700 ring-1 ring-slate-200"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isActive ? "animate-pulse bg-emerald-500" : isPaused ? "bg-amber-500" : "bg-slate-400"
                }`}
              />
              {isActive ? "Campaign Active" : isPaused ? "Campaign Paused" : "Campaign Off"}
            </span>

            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                !emailAccount.configured || smtpCheck.state === "error"
                  ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                  : smtpCheck.state === "ok"
                    ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                    : "bg-slate-50 text-slate-700 ring-1 ring-slate-200"
              }`}
            >
              <PlugZap className="h-3.5 w-3.5" />
              {emailAccount.configured
                ? `${emailAccount.userMasked || emailAccount.host} · :${emailAccount.port}`
                : "SMTP Not Configured"}
            </span>

            {isActive ? (
              <span className="text-xs text-slate-500">
                Next run: <strong className="text-slate-800">{fmtDateTime(automation.nextScheduledRunIso, automation.timezone)} ({automation.timezone})</strong>
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SheetRefreshButton
              sheet="leads"
              label="Refresh Leads from Sheet"
              className="h-8 px-3 text-xs font-semibold"
              onSynced={() => router.refresh()}
            />
            {canManage && emailAccount.configured ? (
              <button
                type="button"
                disabled={isPending}
                onClick={handleTestSmtp}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              >
                {busyKey === "smtp" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />}
                Test SMTP
              </button>
            ) : null}

            {canManage ? (
              isActive ? (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleAutomation("pause")}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900 transition hover:bg-amber-100 disabled:opacity-50"
                >
                  <Pause className="h-3.5 w-3.5" />
                  Pause Campaign
                </button>
              ) : isPaused ? (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleAutomation("resume")}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  Resume Campaign
                </button>
              ) : emailAccount.configured ? (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleAutomation("enable")}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  Enable Automation
                </button>
              ) : null
            ) : null}
          </div>
        </div>

        {/* Inline SMTP Check Result or Missing Config Warning */}
        {!emailAccount.configured ? (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              SMTP is not configured on the server. Add <code className="font-mono">SMTP_HOST</code>,{" "}
              <code className="font-mono">SMTP_PORT</code>, <code className="font-mono">SMTP_USER</code>,{" "}
              <code className="font-mono">SMTP_PASSWORD</code>, and <code className="font-mono">SMTP_FROM</code> to send emails.
            </span>
          </div>
        ) : smtpCheck.state !== "idle" && smtpCheck.text ? (
          <div
            className={`mt-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
              smtpCheck.state === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
          >
            {smtpCheck.state === "ok" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
            )}
            <span>{smtpCheck.text}</span>
          </div>
        ) : null}
      </section>

      {/* 2. FOUR RECONCILED, ACCURATE METRIC CARDS */}
      <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Total Leads</span>
            <span className="rounded-lg bg-indigo-50 p-1.5 text-indigo-600">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">{metrics.totalLeads}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            <span className="font-semibold text-emerald-700">{metrics.eligibleLeads} eligible</span> ·{" "}
            {metrics.contactedLeads} contacted · {metrics.invalidLeads} invalid
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Daily Sending Quota</span>
            <span className="rounded-lg bg-blue-50 p-1.5 text-blue-600">
              <CalendarClock className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            {automation.sentToday} <span className="text-sm font-medium text-slate-400">/ {automation.dailyLimit}</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            <span className="font-semibold text-indigo-700">{automation.remainingToday} remaining today</span> ·{" "}
            {automation.sendTime} {automation.timezone}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">SMTP Delivery Logs</span>
            <span className="rounded-lg bg-emerald-50 p-1.5 text-emerald-600">
              <MailCheck className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            {metrics.acceptedLogs + metrics.deliveredLogs}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {metrics.acceptedLogs} SMTP accepted · {metrics.deliveredLogs} confirmed ·{" "}
            <span className={metrics.failedLogs > 0 ? "font-semibold text-rose-600" : ""}>
              {metrics.failedLogs} failed
            </span>
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Replies &amp; Suppression</span>
            <span className="rounded-lg bg-teal-50 p-1.5 text-teal-600">
              <ShieldCheck className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            {metrics.repliedTotal}{" "}
            <span className="text-sm font-medium text-slate-400">/ {metrics.suppressedCount} unsub</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {scheduledFollowUps.length} active follow-ups · {metrics.duplicateLeads} duplicate lead(s)
          </p>
        </div>
      </section>

      {/* 3. PRIMARY MODE & SECTION TABS */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="inline-flex flex-wrap gap-1.5 rounded-xl bg-slate-100 p-1">
          {(
            [
              { id: "single", label: "Send Single Email", icon: Send },
              { id: "campaigns", label: "Automated Campaigns", icon: CalendarClock },
              { id: "leads", label: `Leads (${metrics.totalLeads})`, icon: Users },
              { id: "logs", label: `Delivery Logs (${logs.length})`, icon: MailCheck },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? "bg-white text-indigo-700 shadow-2xs ring-1 ring-slate-200/80"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* MODE 1: SEND SINGLE EMAIL                                             */}
      {/* ===================================================================== */}
      {tab === "single" ? (
        <div className="grid gap-6 xl:grid-cols-12">
          {/* Composer Column */}
          <div className="space-y-5 xl:col-span-6">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Compose Single Email</h2>
                  <p className="text-xs text-slate-500">
                    Select one lead or client, customize the message, preview it live, and send via SMTP.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSingleSubject(dailyCampaign.subjectTemplate);
                    setSingleBody(dailyCampaign.bodyTemplate);
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset Template
                </button>
              </div>

              {/* Searchable Recipient Picker */}
              <div className="mt-4 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700">Recipient</label>
                  <span className="text-[11px] font-medium text-slate-500">
                    Showing {singleFilteredOptions.length} of {recipients.length} contact(s)
                  </span>
                </div>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={singleSearch}
                    onChange={(e) => setSingleSearch(e.target.value)}
                    placeholder="Filter leads or clients by name, company, or email..."
                    className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
                <select
                  value={singleTargetKey}
                  onChange={(e) => setSingleTargetKey(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                >
                  {singleFilteredOptions.length === 0 ? (
                    <option value="">No matching recipients</option>
                  ) : (
                    singleFilteredOptions.map((r) => {
                      const optOut = enrollmentMap.get(r.key)?.optedOut;
                      const suffix = optOut
                        ? " [UNSUBSCRIBED]"
                        : !r.emailValid
                          ? " [INVALID EMAIL]"
                          : "";
                      return (
                        <option key={r.key} value={r.key}>
                          [{r.kind === "lead" ? "Lead" : "Client"}] {r.name}
                          {r.companyName ? ` · ${r.companyName}` : ""} — {r.email || "No email"}
                          {suffix}
                        </option>
                      );
                    })
                  )}
                </select>

                {/* Recipient Eligibility Warning */}
                {singleRecipient && (!singleRecipient.emailValid || singleEnrollment?.optedOut) ? (
                  <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                    <span>
                      {singleEnrollment?.optedOut
                        ? "This contact has unsubscribed and is on your suppression list. Sending is blocked."
                        : `Cannot send to this contact: ${singleRecipient.emailInvalidReason}.`}
                    </span>
                  </div>
                ) : null}
              </div>

              {/* Personalization Tokens */}
              <div className="mt-4">
                <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Personalization Tokens (click to insert)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {OUTREACH_PLACEHOLDERS.map((p) => (
                    <button
                      key={p.token}
                      type="button"
                      onClick={() => setSingleBody((prev) => `${prev}${p.token}`)}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] font-medium text-indigo-700 transition hover:border-indigo-300 hover:bg-indigo-50"
                    >
                      {p.token}
                    </button>
                  ))}
                </div>
              </div>

              {/* Editable Subject & Body */}
              <div className="mt-4 space-y-3.5">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">Subject</label>
                  <input
                    type="text"
                    value={singleSubject}
                    onChange={(e) => setSingleSubject(e.target.value)}
                    placeholder="Enter email subject..."
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">Message</label>
                  <textarea
                    rows={10}
                    value={singleBody}
                    onChange={(e) => setSingleBody(e.target.value)}
                    placeholder="Write your personalized message..."
                    className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm leading-relaxed text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={singleScheduleFollowUp}
                    onChange={(e) => setSingleScheduleFollowUp(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  Automatically schedule 3-stage follow-up (+{followForm.followUpDelayDays}d / +{followForm.followUp2DelayDays}d / +{followForm.followUp3DelayDays}d) if no reply
                </label>
              </div>

              {/* Primary Send Button */}
              {canManage && emailAccount.configured ? (
                <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    disabled={!singleCanSend || isPending}
                    onClick={() => {
                      if (!singleRecipient) return;
                      setConfirmModal({
                        mode: "send_single",
                        recipient: singleRecipient,
                        renderedSubject: renderedSingleSubject,
                      });
                    }}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-45"
                  >
                    {busyKey === "send-single" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    Send Email to {singleRecipient?.name || "Recipient"}
                  </button>
                </div>
              ) : null}

              {singleLastSent ? (
                <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/80 p-3 text-xs text-emerald-900">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    {singleLastSent.kind === "test" ? "Test Email" : "Email"} Accepted by SMTP ({singleLastSent.to})
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-emerald-800">
                    {singleLastSent.response} {singleLastSent.messageId ? `· ${singleLastSent.messageId}` : ""}
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          {/* Live Preview + Test Email Column */}
          <div className="space-y-4 xl:col-span-6">
            <BrandedEmailPreviewCard
              fromLabel={emailAccount.from}
              toName={singleCtx.clientName}
              toEmail={singleCtx.email}
              subject={renderedSingleSubject}
              body={renderedSingleBody}
              branding={branding}
              badgeLabel="Single Email Preview"
            />

            {canManage && emailAccount.configured ? (
              <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
                <h3 className="text-xs font-semibold text-slate-900">Send Test Email First</h3>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Sends a <code className="font-mono">[TEST]</code> copy rendered with {singleCtx.clientName}&apos;s data to your inbox before sending to the lead.
                </p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input
                    type="email"
                    value={singleTestEmail}
                    onChange={(e) => setSingleTestEmail(e.target.value)}
                    placeholder="info@getworlddigital.com"
                    className="h-9 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isPending || !singleTestEmail.trim()}
                    onClick={() =>
                      handleSendTest({
                        type: "DAILY",
                        toEmail: singleTestEmail,
                        recipient: singleRecipient,
                        subjectTemplate: singleSubject,
                        bodyTemplate: singleBody,
                        isSingleMode: true,
                      })
                    }
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                  >
                    {busyKey === "test:DAILY" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Mail className="h-3.5 w-3.5" />
                    )}
                    Send Test
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* ===================================================================== */}
      {/* MODE 2: AUTOMATED CAMPAIGNS                                           */}
      {/* ===================================================================== */}
      {tab === "campaigns" ? (
        <div className="space-y-5">
          {/* Campaign Progress & Controls Card */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-slate-900">Scheduled Daily Outreach &amp; Follow-Up Engine</h2>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      isActive
                        ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                        : isPaused
                          ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
                          : "bg-slate-100 text-slate-600 ring-1 ring-slate-200"
                    }`}
                  >
                    {isActive ? "Running on Schedule" : isPaused ? "Paused" : "Disabled"}
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  Vercel Cron runs automatically on the server (every 15 min) — sends up to {automation.dailyLimit}/day starting at {automation.sendTime} ({automation.timezone}) and continues remaining leads the next day.
                </p>
              </div>

              {canManage ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={handleSyncQueue}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${busyKey === "sync" ? "animate-spin" : ""}`} />
                    Sync Eligible Leads
                  </button>

                  {isActive ? (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleAutomation("pause")}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      <Pause className="h-3.5 w-3.5" />
                      Pause
                    </button>
                  ) : isPaused ? (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleAutomation("resume")}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Resume
                    </button>
                  ) : null}

                  {automation.enabled ? (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleAutomation("disable")}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Disable
                    </button>
                  ) : null}

                  {emailAccount.configured && eligibleSendableNow > 0 ? (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => setConfirmModal({ mode: "start_campaign", eligibleNow: eligibleSendableNow })}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white shadow-2xs hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {busyKey === "auto:start" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      Start &amp; Send Batch ({eligibleSendableNow})
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* Progress Bar */}
            <div className="mt-4 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-600">Overall Campaign Progress</span>
                  <span className="font-bold text-slate-900">
                    {automation.contactedCount} / {automation.totalValidContacts} ({automation.progressPct}%)
                  </span>
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-emerald-500 transition-all"
                    style={{ width: `${automation.progressPct}%` }}
                  />
                </div>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Next Scheduled Run</p>
                <p className="mt-1 text-xs font-bold text-slate-900">
                  {isActive ? fmtDateTime(automation.nextScheduledRunIso, automation.timezone) : isPaused ? "Paused" : "Automation Off"}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Last Run</p>
                <p className="mt-1 text-xs font-bold text-slate-900">{fmtDateTime(automation.lastRunAtIso, automation.timezone)}</p>
              </div>
            </div>
          </div>

          {/* Sub-Switch: Daily Template & Schedule | 3-Stage Follow-Up Sequence */}
          <div className="inline-flex gap-1 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setCampaignSection("daily")}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                campaignSection === "daily"
                  ? "bg-white text-indigo-700 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Daily Schedule &amp; Initial Template
            </button>
            <button
              type="button"
              onClick={() => setCampaignSection("followup")}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                campaignSection === "followup"
                  ? "bg-white text-indigo-700 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              3-Stage Follow-Up Sequence ({scheduledFollowUps.length} scheduled)
            </button>
          </div>

          {campaignSection === "daily" ? (
            <div className="grid gap-6 xl:grid-cols-12">
              <div className="space-y-5 xl:col-span-6">
                {/* Schedule Form */}
                <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <h3 className="text-sm font-semibold text-slate-900">Schedule &amp; Daily Limit</h3>
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={dailyForm.enabled}
                        disabled={!canManage}
                        onChange={(e) => setDailyForm((p) => ({ ...p, enabled: e.target.checked }))}
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                      />
                      Auto-send daily
                    </label>
                  </div>
                  <div className="mt-4 grid gap-3.5 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Send Time</label>
                      <input
                        type="time"
                        value={dailyForm.sendTime}
                        disabled={!canManage}
                        onChange={(e) => setDailyForm((p) => ({ ...p, sendTime: e.target.value }))}
                        className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Timezone</label>
                      <select
                        value={dailyForm.timezone}
                        disabled={!canManage}
                        onChange={(e) => setDailyForm((p) => ({ ...p, timezone: e.target.value }))}
                        className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-900"
                      >
                        {TIMEZONES.map((tz) => (
                          <option key={tz.value} value={tz.value}>
                            {tz.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Daily Limit</label>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={dailyForm.dailyLimit}
                        disabled={!canManage}
                        onChange={(e) => setDailyForm((p) => ({ ...p, dailyLimit: Number(e.target.value) || 50 }))}
                        className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900"
                      />
                    </div>
                  </div>
                </div>

                {/* Daily Initial Template */}
                <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <h3 className="text-sm font-semibold text-slate-900">Initial Campaign Email Template</h3>
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                      <Sparkles className="h-3 w-3" />
                      Day 0
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {OUTREACH_PLACEHOLDERS.map((p) => (
                      <button
                        key={p.token}
                        type="button"
                        disabled={!canManage}
                        onClick={() => setDailyForm((prev) => ({ ...prev, bodyTemplate: `${prev.bodyTemplate}${p.token}` }))}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-indigo-700 hover:bg-indigo-50"
                      >
                        {p.token}
                      </button>
                    ))}
                  </div>
                  <div className="mt-4 space-y-3.5">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Subject Template</label>
                      <input
                        type="text"
                        disabled={!canManage}
                        value={dailyForm.subjectTemplate}
                        onChange={(e) => setDailyForm((p) => ({ ...p, subjectTemplate: e.target.value }))}
                        className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Body Template</label>
                      <textarea
                        rows={9}
                        disabled={!canManage}
                        value={dailyForm.bodyTemplate}
                        onChange={(e) => setDailyForm((p) => ({ ...p, bodyTemplate: e.target.value }))}
                        className="w-full rounded-lg border border-slate-200 p-3 text-sm leading-relaxed text-slate-900"
                      />
                    </div>
                  </div>
                  {canManage ? (
                    <div className="mt-4 flex justify-end border-t border-slate-100 pt-4">
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={handleSaveDailyCampaign}
                        className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        {busyKey === "save-daily" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                        Save Campaign Settings
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="space-y-4 xl:col-span-6">
                <div className="space-y-2 rounded-xl border border-slate-200/80 bg-white px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                      <Eye className="h-4 w-4 text-indigo-600" />
                      Preview with lead ({campaignPreviewOptions.length} of {recipients.length})
                    </span>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={campaignPreviewSearch}
                        onChange={(e) => setCampaignPreviewSearch(e.target.value)}
                        placeholder="Search any lead..."
                        className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2 text-xs text-slate-900"
                      />
                    </div>
                    <select
                      value={campaignPreviewKey}
                      onChange={(e) => setCampaignPreviewKey(e.target.value)}
                      className="h-8 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs text-slate-800"
                    >
                      {campaignPreviewOptions.map((r) => (
                        <option key={r.key} value={r.key}>
                          {r.name} {r.companyName ? `(${r.companyName})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <BrandedEmailPreviewCard
                  fromLabel={emailAccount.from}
                  toName={campaignCtx.clientName}
                  toEmail={campaignCtx.email}
                  subject={renderOutreachTemplate(dailyForm.subjectTemplate, campaignCtx)}
                  body={renderOutreachTemplate(dailyForm.bodyTemplate, campaignCtx)}
                  branding={branding}
                  badgeLabel="Automated Initial Email"
                />

                {canManage && emailAccount.configured ? (
                  <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3.5 sm:flex-row">
                    <input
                      type="email"
                      value={campaignTestEmail}
                      onChange={(e) => setCampaignTestEmail(e.target.value)}
                      placeholder="Test recipient email"
                      className="h-9 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900"
                    />
                    <button
                      type="button"
                      disabled={isPending || !campaignTestEmail.trim()}
                      onClick={() =>
                        handleSendTest({
                          type: "DAILY",
                          toEmail: campaignTestEmail,
                          recipient: campaignPreviewRecipient,
                          subjectTemplate: dailyForm.subjectTemplate,
                          bodyTemplate: dailyForm.bodyTemplate,
                        })
                      }
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Send Test Copy
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          ) : (
            /* 3-Stage Follow-Up Sequence Editor & Queue */
            <div className="space-y-5">
              <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">3-Stage Automated Follow-Up Sequence</h3>
                    <p className="text-xs text-slate-500">
                      Automatically stops if a lead replies, unsubscribes, or is opted out.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={followForm.enabled}
                        disabled={!canManage}
                        onChange={(e) => setFollowForm((p) => ({ ...p, enabled: e.target.checked }))}
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                      />
                      Auto Follow-Ups Enabled
                    </label>
                    {canManage && emailAccount.configured && scheduledFollowUps.length > 0 ? (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleSendDueFollowUps(undefined, false)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Process Due Follow-Ups
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                      Day 0
                    </span>
                    <p className="mt-2 text-xs font-semibold text-slate-900">Initial Introduction</p>
                    <p className="text-[11px] text-slate-500">First personalized outreach</p>
                  </div>
                  {(
                    [
                      { step: 1 as const, title: "First Follow-Up", field: "followUpDelayDays" as const, val: followForm.followUpDelayDays, desc: "Days after initial email" },
                      { step: 2 as const, title: "Second Follow-Up", field: "followUp2DelayDays" as const, val: followForm.followUp2DelayDays, desc: "Additional days after #1" },
                      { step: 3 as const, title: "Final Follow-Up", field: "followUp3DelayDays" as const, val: followForm.followUp3DelayDays, desc: "Additional days after #2" },
                    ]
                  ).map((s) => (
                    <div
                      key={s.step}
                      onClick={() => setFollowUpStage(s.step)}
                      className={`cursor-pointer rounded-xl border p-3.5 transition ${
                        followUpStage === s.step
                          ? "border-indigo-500 bg-indigo-50/60 ring-2 ring-indigo-500/15"
                          : "border-slate-200 bg-white hover:border-indigo-300"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-700">
                          Stage {s.step}
                        </span>
                        <div className="flex items-center gap-1 text-[11px] font-semibold" onClick={(e) => e.stopPropagation()}>
                          <span>+</span>
                          <input
                            type="number"
                            min={1}
                            max={60}
                            disabled={!canManage}
                            value={s.val}
                            onChange={(e) =>
                              setFollowForm((p) => ({
                                ...p,
                                [s.field]: Math.max(1, Number(e.target.value) || 1),
                              }))
                            }
                            className="h-6 w-12 rounded border border-slate-300 bg-white px-1 text-center text-xs font-bold text-slate-900"
                          />
                          <span>d</span>
                        </div>
                      </div>
                      <p className="mt-2 text-xs font-semibold text-slate-900">{s.title}</p>
                      <p className="text-[11px] text-slate-500">{s.desc}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid gap-6 xl:grid-cols-12">
                <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs xl:col-span-6">
                  <h4 className="border-b border-slate-100 pb-3 text-sm font-semibold text-slate-900">
                    Stage #{followUpStage} Template
                  </h4>
                  <div className="mt-4 space-y-3.5">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Subject</label>
                      <input
                        type="text"
                        disabled={!canManage}
                        value={activeFollowSubject}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (followUpStage === 1) setFollowForm((p) => ({ ...p, subjectTemplate: v }));
                          else if (followUpStage === 2) setFollowForm((p) => ({ ...p, followUp2Subject: v }));
                          else setFollowForm((p) => ({ ...p, followUp3Subject: v }));
                        }}
                        className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Message Body</label>
                      <textarea
                        rows={9}
                        disabled={!canManage}
                        value={activeFollowBody}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (followUpStage === 1) setFollowForm((p) => ({ ...p, bodyTemplate: v }));
                          else if (followUpStage === 2) setFollowForm((p) => ({ ...p, followUp2Body: v }));
                          else setFollowForm((p) => ({ ...p, followUp3Body: v }));
                        }}
                        className="w-full rounded-lg border border-slate-200 p-3 text-sm leading-relaxed text-slate-900"
                      />
                    </div>
                  </div>
                  {canManage ? (
                    <div className="mt-4 flex justify-end border-t border-slate-100 pt-4">
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={handleSaveFollowUpSequence}
                        className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        <Save className="h-3.5 w-3.5" />
                        Save All 3 Stages
                      </button>
                    </div>
                  ) : null}
                </div>

                <div className="xl:col-span-6">
                  <BrandedEmailPreviewCard
                    fromLabel={emailAccount.from}
                    toName={campaignCtx.clientName}
                    toEmail={campaignCtx.email}
                    subject={renderOutreachTemplate(activeFollowSubject, campaignCtx)}
                    body={renderOutreachTemplate(activeFollowBody, campaignCtx)}
                    branding={branding}
                    badgeLabel={`Follow-Up Stage #${followUpStage}`}
                  />
                </div>
              </div>

              {/* Scheduled Follow-Up Queue Table */}
              <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
                <div className="border-b border-slate-100 px-5 py-3.5">
                  <h4 className="text-sm font-semibold text-slate-900">
                    Scheduled Follow-Up Queue ({scheduledFollowUps.length})
                  </h4>
                </div>
                {scheduledFollowUps.length === 0 ? (
                  <div className="px-6 py-10 text-center text-xs text-slate-500">
                    No follow-ups scheduled yet. After initial emails are sent, follow-ups are automatically queued here.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-100 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="px-4 py-3">Recipient</th>
                          <th className="px-4 py-3">Next Stage</th>
                          <th className="px-4 py-3">Due</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {scheduledFollowUps.slice(0, 50).map((e) => {
                          const nextStage = Math.min(3, (e.followUpStep || 0) + 1);
                          const isDue = e.followUpDueAt ? new Date(e.followUpDueAt).getTime() <= renderedAtMs : false;
                          return (
                            <tr key={e.id} className="hover:bg-slate-50/70">
                              <td className="px-4 py-3">
                                <div className="font-semibold text-slate-900">{e.recipientName}</div>
                                <div className="text-[11px] text-slate-500">{e.recipientEmail || "—"}</div>
                              </td>
                              <td className="px-4 py-3">
                                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200">
                                  Stage {nextStage} of 3
                                </span>
                              </td>
                              <td className="px-4 py-3">
                                <span className={isDue ? "font-semibold text-amber-700" : "text-slate-700"}>
                                  {fmtDateTime(e.followUpDueAt, automation.timezone)}
                                </span>
                                {isDue ? (
                                  <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                    DUE
                                  </span>
                                ) : null}
                              </td>
                              <td className="px-4 py-3">
                                <div className="flex items-center justify-end gap-1.5">
                                  {canManage ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEditingEnrollment({
                                            targetKind: e.targetKind,
                                            targetId: e.targetId,
                                            name: e.recipientName,
                                            email: e.recipientEmail || "",
                                            dueAt: fmtDateInput(e.followUpDueAt),
                                            subject: e.customFollowUpSubject || followForm.subjectTemplate,
                                            body: e.customFollowUpBody || followForm.bodyTemplate,
                                          })
                                        }
                                        className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                      >
                                        <Edit3 className="h-3 w-3" />
                                        Edit
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isPending}
                                        onClick={() =>
                                          handleQuickStatus({ kind: e.targetKind, id: e.targetId }, { replied: true })
                                        }
                                        className="inline-flex h-7 items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2 text-[11px] font-medium text-teal-700 hover:bg-teal-100"
                                      >
                                        <Check className="h-3 w-3" />
                                        Replied
                                      </button>
                                      {emailAccount.configured ? (
                                        <button
                                          type="button"
                                          disabled={isPending}
                                          onClick={() => handleSendDueFollowUps([e.id], true)}
                                          className="inline-flex h-7 items-center gap-1 rounded-md bg-indigo-600 px-2.5 text-[11px] font-semibold text-white hover:bg-indigo-700"
                                        >
                                          <Send className="h-3 w-3" />
                                          Send Now
                                        </button>
                                      ) : null}
                                    </>
                                  ) : null}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* ===================================================================== */}
      {/* DEDICATED LEADS SECTION                                               */}
      {/* ===================================================================== */}
      {tab === "leads" ? (
        <LeadsDirectoryTab
          rows={enrichedRows}
          canManage={canManage}
          canImportLeads={canImportLeads}
          smtpConfigured={emailAccount.configured}
          isPending={isPending}
          onComposeSingle={(rowKey) => {
            setSingleTargetKey(rowKey);
            setTab("single");
          }}
          onBulkSend={openBulkSendModal}
          onBulkEligibility={handleBulkEligibility}
          onQuickStatus={handleQuickStatus}
          onRefresh={() => router.refresh()}
        />
      ) : null}

      {/* ===================================================================== */}
      {/* DELIVERY LOGS & SUPPRESSION LIST                                      */}
      {/* ===================================================================== */}
      {tab === "logs" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex gap-1 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setLogsView("logs")}
                className={`rounded-lg px-3.5 py-1.5 transition ${
                  logsView === "logs" ? "bg-white text-indigo-700 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Delivery &amp; Bounce Logs ({logs.length})
              </button>
              <button
                type="button"
                onClick={() => setLogsView("suppression")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition ${
                  logsView === "suppression"
                    ? "bg-white text-amber-800 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                Unsubscribed &amp; Suppression ({metrics.suppressedCount})
              </button>
            </div>
          </div>

          {logsView === "logs" ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: "ALL", label: "All" },
                      { id: "SMTP_ACCEPTED", label: "SMTP Accepted" },
                      { id: "DELIVERED", label: "Delivered" },
                      { id: "FAILED", label: "Failed / Bounced" },
                      { id: "SKIPPED", label: "Skipped" },
                      { id: "TEST", label: "Test Sends" },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setLogFilter(f.id)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                        logFilter === f.id
                          ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-slate-500">
                  <strong>SMTP Accepted</strong> = accepted by mail server · <strong>Delivered</strong> = explicitly confirmed delivery.
                </p>
              </div>

              <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-100 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Time</th>
                        <th className="px-4 py-3">Recipient</th>
                        <th className="px-4 py-3">Stage</th>
                        <th className="px-4 py-3">Subject</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">SMTP Response / Bounce Error</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredLogs.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-6 py-12 text-center text-xs text-slate-500">
                            No delivery logs match this filter yet.
                          </td>
                        </tr>
                      ) : (
                        filteredLogs.map((log) => {
                          const badge = deliveryBadge(log.status);
                          const stageLabel =
                            log.campaignType === "TEST"
                              ? "Test"
                              : log.campaignType === "FOLLOWUP"
                                ? `Follow-Up #${log.followUpStep || 1}`
                                : "Initial";
                          return (
                            <tr key={log.id} className="hover:bg-slate-50/60">
                              <td className="whitespace-nowrap px-4 py-3 text-slate-500">{fmtDateTime(log.sentAt)}</td>
                              <td className="px-4 py-3">
                                <div className="font-semibold text-slate-900">{log.recipientName}</div>
                                <div className="text-[11px] text-slate-500">{log.recipientEmail}</div>
                              </td>
                              <td className="px-4 py-3">
                                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                                  {stageLabel}
                                </span>
                              </td>
                              <td className="max-w-[220px] truncate px-4 py-3 font-medium text-slate-800" title={log.subject}>
                                {log.subject}
                              </td>
                              <td className="px-4 py-3">
                                <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                                  {badge.label}
                                </span>
                              </td>
                              <td className="max-w-[260px] truncate px-4 py-3 font-mono text-[11px]" title={log.error || log.smtpResponse || log.messageId || ""}>
                                {log.error ? (
                                  <span className="text-rose-600">{log.error}</span>
                                ) : log.smtpResponse ? (
                                  <span className="text-slate-600">{log.smtpResponse}</span>
                                ) : log.messageId ? (
                                  <span className="text-slate-500">{log.messageId}</span>
                                ) : (
                                  "—"
                                )}
                              </td>
                              <td className="px-4 py-3">
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setViewingLog(log)}
                                    className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                  >
                                    <Eye className="h-3 w-3" />
                                    View
                                  </button>
                                  {canManage && (log.status === "SMTP_ACCEPTED" || log.status === "SENT") ? (
                                    <button
                                      type="button"
                                      disabled={isPending}
                                      onClick={() => handleConfirmDelivered(log.id)}
                                      className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                                    >
                                      <Check className="h-3 w-3" />
                                      Confirm Delivered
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
              </div>
            </>
          ) : (
            /* Suppression & Unsubscribe List */
            <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
              <div className="border-b border-slate-100 px-5 py-3.5">
                <h3 className="text-sm font-semibold text-slate-900">Unsubscribed &amp; Suppressed Contacts</h3>
                <p className="text-xs text-slate-500">
                  These email addresses are globally blocked from both single emails and automated campaigns.
                </p>
              </div>
              {metrics.suppressedRows.length === 0 ? (
                <div className="px-6 py-12 text-center text-xs text-slate-500">
                  No contacts have unsubscribed or been added to the suppression list.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-100 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Name</th>
                        <th className="px-4 py-3">Email</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3">Suppressed On</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {metrics.suppressedRows.map((e) => (
                        <tr key={e.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 font-semibold text-slate-900">{e.recipientName}</td>
                          <td className="px-4 py-3 text-slate-700">{e.recipientEmail || "—"}</td>
                          <td className="px-4 py-3 uppercase text-[11px] font-semibold text-slate-500">{e.targetKind}</td>
                          <td className="px-4 py-3 text-slate-500">{fmtDateTime(e.optedOutAt || e.updatedAt)}</td>
                          <td className="px-4 py-3 text-right">
                            {canManage ? (
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() =>
                                  handleQuickStatus(
                                    { kind: e.targetKind, id: e.targetId },
                                    { optedOut: false },
                                  )
                                }
                                className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                Remove from Suppression
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      ) : null}

      {/* ===================================================================== */}
      {/* CONFIRMATION MODAL (Single Send & Bulk Campaign Send)                 */}
      {/* ===================================================================== */}
      {confirmModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                  <Send className="h-4 w-4" />
                </span>
                <h3 className="text-sm font-bold text-slate-900">
                  {confirmModal.mode === "send_single"
                    ? "Confirm Send Email"
                    : confirmModal.mode === "start_campaign"
                      ? `Confirm Start Campaign (${confirmModal.eligibleNow} leads)`
                      : `Confirm Bulk Send (${confirmModal.targets.length} selected)`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 px-5 py-4 text-xs text-slate-600">
              {confirmModal.mode === "send_single" ? (
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-slate-700">
                  <div>
                    <span className="font-semibold text-slate-500">From:</span> {emailAccount.from}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-500">To:</span> {confirmModal.recipient.name} &lt;
                    {confirmModal.recipient.email}&gt;
                  </div>
                  <div>
                    <span className="font-semibold text-slate-500">Subject:</span>{" "}
                    <span className="font-semibold text-slate-900">{confirmModal.renderedSubject}</span>
                  </div>
                </div>
              ) : (
                <>
                  <p className="leading-relaxed">
                    {confirmModal.mode === "start_campaign"
                      ? `This enables daily automation and sends up to ${confirmModal.eligibleNow} personalized email(s) right now within today's remaining quota (${automation.remainingToday}/${automation.dailyLimit}).`
                      : `This will send personalized GetWorld Digital emails via SMTP (${emailAccount.from}) to ${confirmModal.targets.length} selected eligible contact(s).`}
                  </p>
                  <ul className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11.5px] text-slate-700">
                    <li className="flex items-center gap-2">
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                      Invalid, test, duplicate, and suppressed emails are excluded automatically.
                    </li>
                    <li className="flex items-center gap-2">
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                      Unsubscribe link included; follow-ups auto-stop on reply or opt-out.
                    </li>
                  </ul>
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeConfirmedAction}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Send className="h-3.5 w-3.5" />
                Confirm &amp; Send
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* EDIT PER-RECIPIENT FOLLOW-UP MODAL */}
      {editingEnrollment ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Customize Follow-Up · {editingEnrollment.name}</h3>
                <p className="text-[11px] text-slate-500">{editingEnrollment.email}</p>
              </div>
              <button type="button" onClick={() => setEditingEnrollment(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 px-5 py-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Due Date &amp; Time</label>
                <input
                  type="datetime-local"
                  value={editingEnrollment.dueAt}
                  onChange={(e) => setEditingEnrollment((p) => (p ? { ...p, dueAt: e.target.value } : null))}
                  className="h-9 w-full rounded-lg border border-slate-200 px-3 text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Custom Subject</label>
                <input
                  type="text"
                  value={editingEnrollment.subject}
                  onChange={(e) => setEditingEnrollment((p) => (p ? { ...p, subject: e.target.value } : null))}
                  className="h-9 w-full rounded-lg border border-slate-200 px-3 text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Custom Message</label>
                <textarea
                  rows={6}
                  value={editingEnrollment.body}
                  onChange={(e) => setEditingEnrollment((p) => (p ? { ...p, body: e.target.value } : null))}
                  className="w-full rounded-lg border border-slate-200 p-2.5 text-xs leading-relaxed text-slate-900"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => setEditingEnrollment(null)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={handleSavePerRecipientFollowUp}
                className="h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                Save Follow-Up
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* VIEW LOG EMAIL MODAL */}
      {viewingLog ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Delivery Log Details</h3>
                <p className="text-[11px] text-slate-500">
                  {viewingLog.recipientName} ({viewingLog.recipientEmail}) · {fmtDateTime(viewingLog.sentAt)}
                </p>
              </div>
              <button type="button" onClick={() => setViewingLog(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 p-5">
              <BrandedEmailPreviewCard
                fromLabel={emailAccount.from}
                toName={viewingLog.recipientName}
                toEmail={viewingLog.recipientEmail}
                subject={viewingLog.subject}
                body={viewingLog.body}
                branding={branding}
                badgeLabel={viewingLog.status}
              />
              {viewingLog.smtpResponse || viewingLog.messageId || viewingLog.error ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-700">
                  {viewingLog.messageId ? <div>Message-ID: {viewingLog.messageId}</div> : null}
                  {viewingLog.smtpResponse ? <div>SMTP Response: {viewingLog.smtpResponse}</div> : null}
                  {viewingLog.error ? <div className="text-rose-600">Error: {viewingLog.error}</div> : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
