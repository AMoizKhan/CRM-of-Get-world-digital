import { notFound } from "next/navigation";
import { UserForm } from "@/components/forms/user-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { isoDate } from "@/lib/dates";
import { can } from "@/lib/permissions/access";
import { rolesForActor } from "@/lib/services/options";
import { getUserForEdit } from "@/lib/services/users";

export default async function EditUserPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "users.update")) return <Forbidden />;
  const { id } = await params;
  const account = await getUserForEdit(user, id, "users");
  if (!account) notFound();
  const roles = await rolesForActor(user);
  return (
    <div>
      <PageHeader
        title={`Edit ${account.name}`}
        crumbs={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Users", href: "/dashboard/users" },
          { label: account.name, href: `/dashboard/users/${id}` },
          { label: "Edit" },
        ]}
      />
      <UserForm
        id={id}
        mode="users"
        roles={roles}
        isSuperAdmin={user.role === "SUPER_ADMIN"}
        initial={{
          name: account.name,
          email: account.email,
          phone: account.phone || "",
          designation: account.designation || "",
          department: account.department || "",
          joiningDate: isoDate(account.joiningDate),
          roleId: account.roleId,
          status: account.status,
          password: "",
          allowedModules: account.resolvedModules,
        }}
      />
    </div>
  );
}