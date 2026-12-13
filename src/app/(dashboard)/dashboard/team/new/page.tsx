import { UserForm } from "@/components/forms/user-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import { rolesForActor } from "@/lib/services/options";

export default async function NewTeamMemberPage() {
  const user = await requireUser();
  if (!can(user, "team.create")) return <Forbidden />;
  const roles = await rolesForActor(user);
  return (
    <div>
      <PageHeader
        title="Add team member"
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Team", href: "/dashboard/team" }, { label: "New" }]}
      />
      <UserForm mode="team" roles={roles} isSuperAdmin={user.role === "SUPER_ADMIN"} />
    </div>
  );
}