import { notFound } from "next/navigation";
import { UserForm } from "@/components/forms/user-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { isoDate } from "@/lib/dates";
import { can } from "@/lib/permissions/access";
import { rolesForActor } from "@/lib/services/options";
import { getUserForEdit } from "@/lib/services/users";

export default async function EditTeamMemberPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "team.update")) return <Forbidden />;
  const { id } = await params;
  const member = await getUserForEdit(user, id, "team");
  if (!member) notFound();
  const roles = await rolesForActor(user);
  return (
    <div>
      <PageHeader
        title={`Edit ${member.name}`}
        crumbs={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Team", href: "/dashboard/team" },
          { label: member.name, href: `/dashboard/team/${id}` },
          { label: "Edit" },
        ]}
      />
      <UserForm
        id={id}
        mode="team"
        roles={roles}
        isSuperAdmin={user.role === "SUPER_ADMIN"}
        initial={{
          name: member.name,
          email: member.email,
          phone: member.phone || "",
          designation: member.designation || "",
          department: member.department || "",
          joiningDate: isoDate(member.joiningDate),
          roleId: member.roleId,
          status: member.status,
          password: "",
          allowedModules: member.resolvedModules,
        }}
      />
    </div>
  );
}