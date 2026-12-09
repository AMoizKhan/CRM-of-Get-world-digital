import { describe, expect, it } from "vitest";
import { ROLE_PERMISSIONS } from "./catalog";
import { can, canDeactivateUser, roleChangeError, seesFinances } from "./access";

describe("role permissions", () => {
  const admin = { id: "admin", role: "ADMIN", permissions: ROLE_PERMISSIONS.ADMIN };
  const member = { id: "member", role: "TEAM_MEMBER", permissions: ROLE_PERMISSIONS.TEAM_MEMBER };
  const owner = { id: "owner", role: "SUPER_ADMIN", permissions: ROLE_PERMISSIONS.SUPER_ADMIN };

  it("keeps financial data away from team members", () => {
    expect(seesFinances(member)).toBe(false);
    expect(can(member, "payments.read")).toBe(false);
    expect(can(member, "invoices.read")).toBe(false);
    expect(seesFinances(admin)).toBe(true);
  });

  it("prevents admins from creating or editing super admins", () => {
    expect(
      roleChangeError({
        actorRole: "ADMIN",
        actorId: "admin",
        targetRole: "TEAM_MEMBER",
        targetId: "member",
        nextRole: "SUPER_ADMIN",
      }),
    ).toMatch(/super admin/i);
    expect(
      roleChangeError({
        actorRole: "ADMIN",
        actorId: "admin",
        targetRole: "SUPER_ADMIN",
        targetId: "owner",
        nextRole: "ADMIN",
      }),
    ).toMatch(/super admin/i);
    expect(canDeactivateUser({ actorRole: "ADMIN", actorId: "admin", targetRole: "SUPER_ADMIN", targetId: "owner" })).toBeTruthy();
  });

  it("prevents users from changing their own role", () => {
    expect(
      roleChangeError({
        actorRole: "SUPER_ADMIN",
        actorId: "owner",
        targetRole: "SUPER_ADMIN",
        targetId: "owner",
        nextRole: "ADMIN",
      }),
    ).toMatch(/own role/i);
  });

  it("gives the super admin every permission, including settings management", () => {
    expect(can(owner, "settings.manage")).toBe(true);
    expect(can(admin, "settings.manage")).toBe(false);
    expect(can(admin, "clients.delete")).toBe(true);
    expect(can(member, "projects.read")).toBe(false);
    expect(can(member, "projects.read.assigned")).toBe(true);
  });
});
