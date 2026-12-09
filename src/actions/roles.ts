"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { safeError } from "@/lib/activity";
import { updateRolePermissions } from "@/lib/services/roles";
import type { ActionResult } from "@/types/auth";

export async function saveRolePermissionsAction(roleId: string, permissionKeys: string[]): Promise<ActionResult> {
  try {
    const auth = await authorize("roles.manage");
    if (!auth.ok) return auth;
    await updateRolePermissions(auth.user, roleId, permissionKeys);
    revalidatePath("/dashboard/roles");
    revalidatePath(`/dashboard/roles/${roleId}`);
    return { ok: true, message: "Role permissions saved." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}