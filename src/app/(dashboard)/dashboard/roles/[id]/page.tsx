import { notFound } from "next/navigation";
import { RolePermissionsForm } from "@/components/forms/role-permissions-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import { getRole } from "@/lib/services/roles";

export default async function RoleDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "roles.read")) return <Forbidden />;
  const { id } = await params;
  const role = await getRole(user, id);
  if (!role) notFound();
  const keys = role.permissions.map((item) => item.permission.key);
  const readOnly = role.name === "SUPER_ADMIN" || !can(user, "roles.manage");

  return (
    <div>
      <PageHeader
        title={role.name.replaceAll("_", " ")}
        description={role.description || `${role._count.users} users`}
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Roles", href: "/dashboard/roles" }, { label: role.name }]}
      />
      <RolePermissionsForm roleId={role.id} roleName={role.name} initialKeys={keys} readOnly={readOnly} />
    </div>
  );
}