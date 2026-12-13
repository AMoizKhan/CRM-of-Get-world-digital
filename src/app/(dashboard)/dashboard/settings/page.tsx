import Link from "next/link";
import { GoogleSheetsSyncPanel } from "@/components/forms/google-sheets-sync-panel";
import { CompanySettingsForm, NotificationPreferencesForm, PasswordSettingsForm } from "@/components/forms/settings-forms";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { can, canAny } from "@/lib/permissions/access";
import { getSyncStatusSnapshot } from "@/lib/google-sheets";
import { getCompanyProfile, getOwnPreferences } from "@/lib/services/settings";
import { one } from "@/lib/utils";

const sections = [
  { key: "company", label: "Company" },
  { key: "invoice", label: "Invoice defaults" },
  { key: "sync", label: "Google Sheets Sync" },
  { key: "notifications", label: "Notifications" },
  { key: "security", label: "Security" },
] as const;

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  if (!canAny(user, ["settings.read", "settings.manage"])) return <Forbidden />;
  const params = await searchParams;
  const section = (one(params.section) || "company") as (typeof sections)[number]["key"];

  const [company, prefs] = await Promise.all([
    can(user, "settings.manage") ? getCompanyProfile(user) : Promise.resolve(null),
    getOwnPreferences(user),
  ]);

  return (
    <div>
      <PageHeader
        title="Settings"
        description="Company profile, invoicing defaults, and your preferences."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Settings" }]}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        {sections.map((item) => {
          if (item.key === "company" || item.key === "invoice" || item.key === "sync") {
            if (!can(user, "settings.manage")) return null;
          }
          return (
            <Link
              key={item.key}
              href={`/dashboard/settings?section=${item.key}`}
              className={`rounded-lg border px-3 py-2 text-sm ${section === item.key ? "border-primary bg-primary/5 text-primary" : "border-border bg-white"}`}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
      <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
        {section === "company" && company ? (
          <CompanySettingsForm
            initial={{
              companyName: company.companyName,
              website: company.website,
              email: company.email,
              phone: company.phone,
              address: company.address,
              invoicePrefix: company.invoicePrefix,
              currency: company.currency,
              timezone: company.timezone,
              taxRate: company.taxRate.toString(),
              invoiceNotes: company.invoiceNotes,
              logoStoredName: company.logoStoredName,
            }}
          />
        ) : null}
        {section === "invoice" && company ? (
          <CompanySettingsForm
            initial={{
              companyName: company.companyName,
              website: company.website,
              email: company.email,
              phone: company.phone,
              address: company.address,
              invoicePrefix: company.invoicePrefix,
              currency: company.currency,
              timezone: company.timezone,
              taxRate: company.taxRate.toString(),
              invoiceNotes: company.invoiceNotes,
              logoStoredName: company.logoStoredName,
            }}
          />
        ) : null}
        {section === "sync" && can(user, "settings.manage") ? (
          <GoogleSheetsSyncPanel initialStatus={getSyncStatusSnapshot(true)} />
        ) : null}
        {section === "notifications" && prefs ? (
          <NotificationPreferencesForm timezone={prefs.timezone} prefs={(prefs.notificationPrefs as Record<string, boolean>) || {}} />
        ) : null}
        {section === "security" ? <PasswordSettingsForm /> : null}
        {(section === "company" || section === "invoice" || section === "sync") && !can(user, "settings.manage") ? (
          <p className="text-sm text-muted">You need settings.manage to manage company settings and integrations.</p>
        ) : null}
      </section>
    </div>
  );
}