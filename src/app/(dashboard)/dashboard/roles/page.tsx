import Link from "next/link";
import { DataTable } from "@/components/layout/data-table";
import { EmptyState, Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import { listRoles } from "@/lib/services/roles";

export default async function RolesPage() {
  const user = await requireUser();
  if (!can(user, "roles.read")) return <Forbidden />;
  const roles = await listRoles(user);

  return (
    <div>
      <PageHeader
        title="Roles"
        description="Permission sets assigned to user accounts."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Roles" }]}
      />
      {roles.length === 0 ? (
        <EmptyState title="No roles" body="Roles are created during setup." />
      ) : (
        <DataTable columns={["Role", "Description", "Users", ""]}>
          {roles.map((role) => (
            <tr key={role.id}>
              <td className="px-4 py-3 font-medium">{role.name.replaceAll("_", " ")}</td>
              <td className="px-4 py-3">{role.description || "—"}</td>
              <td className="px-4 py-3">{role._count.users}</td>
              <td className="px-4 py-3 text-right">
                <Link href={`/dashboard/roles/${role.id}`} className="text-primary">
                  {can(user, "roles.manage") ? "Edit permissions" : "View"}
                </Link>
              </td>
            </tr>
          ))}
        </DataTable>
      )}
    </div>
  );
}