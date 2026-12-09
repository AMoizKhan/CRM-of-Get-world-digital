export type Actor = {
  id: string;
  role: string;
  permissions: string[];
};

export function can(actor: { permissions: string[] }, permission: string) {
  return actor.permissions.includes(permission);
}

export function canAny(actor: { permissions: string[] }, permissions: string[]) {
  return permissions.some((permission) => actor.permissions.includes(permission));
}

export function seesAllProjects(actor: { permissions: string[] }) {
  return can(actor, "projects.read");
}

export function seesAssignedProjects(actor: { permissions: string[] }) {
  return can(actor, "projects.read") || can(actor, "projects.read.assigned");
}

export function seesFinances(actor: { permissions: string[] }) {
  return canAny(actor, ["payments.read", "invoices.read", "expenses.read", "reports.financial"]);
}

export function roleChangeError(input: {
  actorRole: string;
  actorId: string;
  targetRole: string;
  targetId: string;
  nextRole: string;
}) {
  if (input.actorId === input.targetId && input.nextRole !== input.targetRole) {
    return "You cannot change your own role.";
  }
  if (input.nextRole === "SUPER_ADMIN" && input.actorRole !== "SUPER_ADMIN") {
    return "Only a Super Admin can assign the Super Admin role.";
  }
  if (input.targetRole === "SUPER_ADMIN" && input.actorRole !== "SUPER_ADMIN") {
    return "Only a Super Admin can change a Super Admin account.";
  }
  return null;
}

export function canDeactivateUser(input: {
  actorRole: string;
  actorId: string;
  targetRole: string;
  targetId: string;
}) {
  if (input.actorId === input.targetId) return "You cannot deactivate your own account.";
  if (input.targetRole === "SUPER_ADMIN" && input.actorRole !== "SUPER_ADMIN") {
    return "Only a Super Admin can deactivate a Super Admin account.";
  }
  return null;
}
