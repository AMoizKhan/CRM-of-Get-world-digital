import Link from "next/link";
import { notFound } from "next/navigation";
import { deactivateUserAction } from "@/actions/users";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/dates";
import { can } from "@/lib/permissions/access";
import { getTeamMember } from "@/lib/services/users";

export default async function TeamMemberPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "team.read")) return <Forbidden />;
  const { id } = await params;
  const member = await getTeamMember(user, id);
  if (!member) notFound();

  return (
    <div>
      <PageHeader
        title={member.name}
        description={member.designation || member.email}
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Team", href: "/dashboard/team" }, { label: member.name }]}
        action={
          <div className="flex items-center gap-4">
            {can(user, "team.update") ? (
              <Link href={`/dashboard/team/${member.id}/edit`} className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                Edit
              </Link>
            ) : null}
            {can(user, "users.delete") ? (
              <ConfirmButton label="Deactivate" confirm="Deactivate this user? They will lose access but records remain." action={deactivateUserAction.bind(null, member.id)} />
            ) : null}
          </div>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Profile</h2>
            <StatusBadge status={member.status} />
          </div>
          <dl className="space-y-2 text-sm">
            <Row label="Email" value={member.email} />
            <Row label="Phone" value={member.phone} />
            <Row label="Role" value={member.role.name.replaceAll("_", " ")} />
            <Row label="Department" value={member.department} />
            <Row label="Joined" value={formatDate(member.joiningDate)} />
          </dl>
        </section>
        <div className="space-y-4 lg:col-span-2">
          <Related title="Projects" rows={member.projectMemberships.map((item) => ({ href: `/dashboard/projects/${item.project.id}`, title: `${item.project.code} · ${item.project.name}`, meta: item.project.status }))} />
          <Related title="Open tasks" rows={member.assignedTasks.map((task) => ({ href: `/dashboard/tasks/${task.id}`, title: task.title, meta: task.status }))} />
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{value || "—"}</dd>
    </div>
  );
}

function Related({ title, rows }: { title: string; rows: { href: string; title: string; meta: string }[] }) {
  return (
    <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
      <h2 className="mb-3 font-semibold">{title}</h2>
      {rows.length === 0 ? <p className="text-sm text-muted">None</p> : null}
      <ul className="divide-y divide-border">
        {rows.map((row) => (
          <li key={row.href} className="flex items-center justify-between py-2 text-sm">
            <Link href={row.href} className="font-medium text-primary">
              {row.title}
            </Link>
            <span className="text-muted">{row.meta.replaceAll("_", " ")}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}