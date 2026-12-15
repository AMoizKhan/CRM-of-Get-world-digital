import Link from "next/link";
import { deleteUserAction } from "@/actions/users";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { DataTable } from "@/components/layout/data-table";
import { EmptyState, Filters, Forbidden, Pagination } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { SheetRefreshButton } from "@/components/layout/sheet-refresh-button";
import { PasswordReveal } from "@/components/users/password-reveal";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/dates";
import { can } from "@/lib/permissions/access";
import { listUsers } from "@/lib/services/users";
import { one, parsePage } from "@/lib/utils";

const statuses = [
  { value: "ACTIVE", label: "Active" },
  { value: "INACTIVE", label: "Inactive" },
  { value: "SUSPENDED", label: "Suspended" },
];

export const dynamic = "force-dynamic";

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  if (!can(user, "users.read")) return <Forbidden />;
  const params = await searchParams;
  const q = one(params.q) || "";
  const status = one(params.status) || "";
  const { page, pageSize, skip } = parsePage(one(params.page));
  const { items, total } = await listUsers(user, { q, status, skip, pageSize });
  const query = new URLSearchParams();
  if (q) query.set("q", q);
  if (status) query.set("status", status);

  return (
    <div>
      <PageHeader
        title="Users"
        description="Accounts, roles, and access."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Users" }]}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <SheetRefreshButton sheet="users" label="Refresh from Sheet" />
            {can(user, "users.create") ? (
              <Link href="/dashboard/users/new" className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                Add user
              </Link>
            ) : null}
          </div>
        }
      />
      <Filters q={q} status={status} statuses={statuses} />
      {items.length === 0 ? (
        <EmptyState title="No users" body="Create a user account to grant CRM access." />
      ) : (
        <DataTable
          columns={
            user.role === "SUPER_ADMIN"
              ? ["Name", "Email", "Password", "Phone", "Role", "Status", "Created", ""]
              : ["Name", "Email", "Phone", "Role", "Status", "Created", ""]
          }
        >
          {items.map((row) => (
            <tr key={row.id}>
              <td className="px-4 py-3 font-medium">{row.name}</td>
              <td className="px-4 py-3">{row.email}</td>
              {user.role === "SUPER_ADMIN" ? (
                <td className="px-4 py-3 whitespace-nowrap">
                  <PasswordReveal value={row.savedPassword} />
                </td>
              ) : null}
              <td className="px-4 py-3 whitespace-nowrap">{row.phone || "—"}</td>
              <td className="px-4 py-3">{row.role.name.replaceAll("_", " ")}</td>
              <td className="px-4 py-3">
                <StatusBadge status={row.status} />
              </td>
              <td className="px-4 py-3">{formatDate(row.createdAt)}</td>
              <td className="px-4 py-3 text-right whitespace-nowrap">
                <Link href={`/dashboard/users/${row.id}`} className="mr-3 text-primary">
                  View
                </Link>
                {can(user, "users.update") ? (
                  <Link href={`/dashboard/users/${row.id}/edit`} className="mr-3 text-primary">
                    Edit
                  </Link>
                ) : null}
                {can(user, "users.delete") && row.id !== user.id ? (
                  <ConfirmButton
                    label="Delete"
                    confirm={`Delete user "${row.name}" (${row.email})? They will be logged out immediately and removed from active users.`}
                    action={deleteUserAction.bind(null, row.id)}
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