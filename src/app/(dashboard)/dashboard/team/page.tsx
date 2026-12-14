import Link from "next/link";
import { deleteUserAction } from "@/actions/users";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { DataTable } from "@/components/layout/data-table";
import { EmptyState, Filters, Forbidden, Pagination } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import { listTeam } from "@/lib/services/users";
import { one, parsePage } from "@/lib/utils";

export default async function TeamPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  if (!can(user, "team.read")) return <Forbidden />;
  const params = await searchParams;
  const q = one(params.q) || "";
  const { page, pageSize, skip } = parsePage(one(params.page));
  const { items, total } = await listTeam(user, { q, skip, pageSize });
  const query = new URLSearchParams();
  if (q) query.set("q", q);

  return (
    <div>
      <PageHeader
        title="Team"
        description="People at GetWorld Digital."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Team" }]}
        action={
          can(user, "team.create") ? (
            <Link href="/dashboard/team/new" className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
              Add member
            </Link>
          ) : null
        }
      />
      <Filters q={q} />
      {items.length === 0 ? (
        <EmptyState title="No team members" body="Add colleagues to the team directory." />
      ) : (
        <DataTable columns={["Name", "Email", "Phone", "Role", "Department", ""]}>
          {items.map((member) => (
            <tr key={member.id}>
              <td className="px-4 py-3 font-medium">{member.name}</td>
              <td className="px-4 py-3">{member.email}</td>
              <td className="px-4 py-3 whitespace-nowrap">{member.phone || "—"}</td>
              <td className="px-4 py-3">{member.role.name.replaceAll("_", " ")}</td>
              <td className="px-4 py-3">{member.department || "—"}</td>
              <td className="px-4 py-3 text-right whitespace-nowrap">
                <Link href={`/dashboard/team/${member.id}`} className="mr-3 text-primary">
                  View
                </Link>
                {can(user, "team.update") ? (
                  <Link href={`/dashboard/team/${member.id}/edit`} className="mr-3 text-primary">
                    Edit
                  </Link>
                ) : null}
                {can(user, "users.delete") && member.id !== user.id ? (
                  <ConfirmButton
                    label="Delete"
                    confirm={`Delete team member "${member.name}"? Their account will be deactivated and removed from active lists.`}
                    action={deleteUserAction.bind(null, member.id)}
                  />
                ) : null}
              </td>
            </tr>
          ))}
        </DataTable>
      )}
      <Pagination page={page} total={total} pageSize={pageSize} query={query.toString()} />
    </div>
  );
}