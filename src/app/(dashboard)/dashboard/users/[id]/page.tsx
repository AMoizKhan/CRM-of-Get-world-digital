import Link from "next/link";
import { notFound } from "next/navigation";
import { activateUserAction, deactivateUserAction } from "@/actions/users";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/dates";
import { can } from "@/lib/permissions/access";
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
            {can(user, "users.delete") && !inactive ? (
              <ConfirmButton label="Deactivate" confirm="Deactivate this account?" action={deactivateUserAction.bind(null, account.id)} />
            ) : null}
            {can(user, "users.delete") && inactive ? (
              <ConfirmButton label="Activate" confirm="Reactivate this account?" action={activateUserAction.bind(null, account.id)} />
            ) : null}
          </div>
        }
      />
      <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold">Account</h2>
          <StatusBadge status={account.status} />
        </div>
        <dl className="grid gap-2 text-sm md:grid-cols-2">
          <Row label="Role" value={account.role.name.replaceAll("_", " ")} />
          <Row label="Phone" value={account.phone} />
          <Row label="Department" value={account.department} />
          <Row label="Designation" value={account.designation} />
          <Row label="Joined" value={formatDate(account.joiningDate)} />
          <Row label="Last login" value={formatDate(account.lastLoginAt)} />
          <Row label="Created" value={formatDate(account.createdAt)} />
          <Row label="Timezone" value={account.timezone} />
        </dl>
      </section>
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