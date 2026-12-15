import Link from "next/link";
import { notFound } from "next/navigation";
import { activateUserAction, deactivateUserAction, deleteUserAction } from "@/actions/users";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { PasswordReveal } from "@/components/users/password-reveal";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/dates";
import { can } from "@/lib/permissions/access";
import { PERMISSION_MODULES } from "@/lib/permissions/catalog";
import { getUserAccount } from "@/lib/services/users";

export default async function UserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "users.read")) return <Forbidden />;
  const { id } = await params;
  const account = await getUserAccount(user, id);
  if (!account) notFound();
  const inactive = account.status === "INACTIVE" || account.deletedAt;

  return (
    <div>
      <PageHeader
        title={account.name}
        description={account.email}
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Users", href: "/dashboard/users" }, { label: account.name }]}
        action={
          <div className="flex items-center gap-4">
            {can(user, "users.update") ? (
              <Link href={`/dashboard/users/${account.id}/edit`} className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                Edit
              </Link>
            ) : null}
            {can(user, "users.delete") && !inactive && account.id !== user.id ? (
              <ConfirmButton label="Deactivate" confirm="Deactivate this account?" action={deactivateUserAction.bind(null, account.id)} />
            ) : null}
            {can(user, "users.delete") && inactive ? (
              <ConfirmButton label="Activate" confirm="Reactivate this account?" action={activateUserAction.bind(null, account.id)} />
            ) : null}
            {can(user, "users.delete") && account.id !== user.id ? (
              <ConfirmButton
                label="Delete"
                confirm={`Delete user "${account.name}"? They will be logged out and removed from active users.`}
                action={deleteUserAction.bind(null, account.id)}
                redirectTo="/dashboard/users"
              />
            ) : null}
          </div>
        }
      />
      <div className="space-y-4">
        <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Account</h2>
            <StatusBadge status={account.status} />
          </div>
          <dl className="grid gap-2 text-sm md:grid-cols-2">
            <Row label="Role" value={account.role.name.replaceAll("_", " ")} />
            {user.role === "SUPER_ADMIN" ? (
              <div className="flex items-center justify-between gap-4 border-b border-border/60 py-2">
                <dt className="text-muted">Password</dt>
                <dd>
                  <PasswordReveal value={account.savedPassword} />
                </dd>
              </div>
            ) : null}
            <Row label="Phone" value={account.phone} />
            <Row label="Department" value={account.department} />
            <Row label="Designation" value={account.designation} />
            <Row label="Joined" value={formatDate(account.joiningDate)} />
            <Row label="Last login" value={formatDate(account.lastLoginAt)} />
            <Row label="Created" value={formatDate(account.createdAt)} />
            <Row label="Timezone" value={account.timezone} />
          </dl>
        </section>

        <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Module Access Permissions</h2>
            <span className="text-xs text-muted">
              {account.role.name === "SUPER_ADMIN"
                ? "Full access (Super Admin)"
                : `${account.resolvedModules.length} module${account.resolvedModules.length === 1 ? "" : "s"} enabled`}
            </span>
          </div>
          {account.resolvedModules.length === 0 ? (
            <p className="text-sm text-muted">No modules enabled. Edit this user to assign module access.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {PERMISSION_MODULES.filter((mod) => account.resolvedModules.includes(mod.key)).map((mod) => (
                <span
                  key={mod.key}
                  className="inline-flex items-center rounded-lg border border-primary/25 bg-primary-soft/60 px-3 py-1 text-xs font-semibold text-primary"
                >
                  {mod.label}
                </span>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex justify-between gap-4 border-b border-border/60 py-2">
      <dt className="text-muted">{label}</dt>
      <dd>{value || "—"}</dd>
    </div>
  );
}