import "server-only";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { getSheetRecordById, isSheetConfigured, listSheetRecords } from "@/lib/google-sheets";
import { hashPassword, passwordError, verifyPassword } from "@/lib/auth/password";
import { hashToken, SESSION_COOKIE } from "@/lib/auth/tokens";
import { can } from "@/lib/permissions/access";
import { emptyToNull } from "@/lib/utils";
import { decimalOrNull } from "@/lib/values";
import { companySchema } from "@/lib/validation/schemas";
import type { z } from "zod";

type CompanyInput = z.infer<typeof companySchema>;
import type { CurrentUser } from "@/types/auth";
import type { NotificationType } from "../../../generated/prisma/client";
import type { Prisma } from "../../../generated/prisma/client";

export async function getCompanyProfile(user: CurrentUser) {
  if (!can(user, "settings.manage")) throw new Error("You do not have permission to do that.");
  try {
    return await prisma.companySetting.upsert({
      where: { id: "default" },
      update: {},
      create: { id: "default" },
    });
  } catch {
    if (isSheetConfigured("company")) {
      const byDefault = await getSheetRecordById("company", "default").catch(() => ({ record: null }));
      const rec =
        byDefault.record ??
        (await listSheetRecords("company", { page: 1, pageSize: 1 }).catch(() => ({ items: [] }))).items[0] ??
        null;
      if (rec) {
        return {
          id: rec.id,
          companyName: String(rec.companyName || "GetWorld Digital"),
          website: String(rec.website || ""),
          email: String(rec.email || ""),
          phone: String(rec.phone || "") || null,
          address: String(rec.address || "") || null,
          invoicePrefix: String(rec.invoicePrefix || "GWD"),
          currency: String(rec.currency || "USD"),
          timezone: String(rec.timezone || "UTC"),
          taxRate: String(rec.taxRate || "0"),
          invoiceNotes: String(rec.invoiceNotes || "") || null,
          logoStoredName: null as string | null,
          createdAt: rec.createdAt ? new Date(rec.createdAt) : new Date(),
          updatedAt: rec.updatedAt ? new Date(rec.updatedAt) : new Date(),
        };
      }
    }
    return {
      id: "default",
      companyName: "GetWorld Digital",
      website: "https://getworld.digital",
      email: "hello@getworld.digital",
      phone: null as string | null,
      address: null as string | null,
      invoicePrefix: "GWD",
      currency: "USD",
      timezone: "UTC",
      taxRate: "0",
      invoiceNotes: null as string | null,
      logoStoredName: null as string | null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }
}

export async function saveCompanyProfile(user: CurrentUser, input: CompanyInput, logoStoredName?: string | null) {
  if (!can(user, "settings.manage")) throw new Error("You do not have permission to do that.");
  const fields = {
    companyName: input.companyName.trim(),
    website: emptyToNull(input.website) ?? "",
    email: input.email.trim(),
    phone: emptyToNull(input.phone),
    address: emptyToNull(input.address),
    invoicePrefix: input.invoicePrefix.trim(),
    currency: input.currency.trim().toUpperCase(),
    timezone: input.timezone.trim(),
    taxRate: decimalOrNull(input.taxRate) ?? "0",
    invoiceNotes: emptyToNull(input.invoiceNotes),
    ...(logoStoredName !== undefined ? { logoStoredName } : {}),
  };
  const saved = await prisma.companySetting.upsert({
    where: { id: "default" },
    update: fields,
    create: { id: "default", ...fields },
  });
  await logActivity({
    userId: user.id,
    action: "settings.company_updated",
    entityType: "CompanySetting",
    entityId: "default",
  });
  return saved;
}

export async function changeOwnPassword(user: CurrentUser, currentPassword: string, newPassword: string) {
  const policy = passwordError(newPassword);
  if (policy) throw new Error(policy);

  const row = await prisma.user.findUnique({
    where: { id: user.id },
    select: { passwordHash: true },
  });
  if (!row) throw new Error("User not found.");
  const valid = await verifyPassword(currentPassword, row.passwordHash);
  if (!valid) throw new Error("Current password is incorrect.");

  const passwordHash = await hashPassword(newPassword);
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash, mustChangePassword: false },
  });

  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const currentHash = token ? hashToken(token) : null;
  await prisma.userSession.deleteMany({
    where: currentHash ? { userId: user.id, NOT: { tokenHash: currentHash } } : { userId: user.id },
  });

  await logActivity({
    userId: user.id,
    action: "user.password_changed",
    entityType: "User",
    entityId: user.id,
  });
}

export async function getOwnPreferences(user: CurrentUser) {
  if (!can(user, "settings.read")) throw new Error("You do not have permission to do that.");
  try {
    return await prisma.user.findUnique({
      where: { id: user.id },
      select: { timezone: true, notificationPrefs: true },
    });
  } catch {
    return { timezone: user.timezone || "UTC", notificationPrefs: {} };
  }
}

export async function saveOwnPreferences(
  user: CurrentUser,
  timezone: string,
  prefs: Partial<Record<NotificationType, boolean>>,
) {
  if (!can(user, "settings.read")) throw new Error("You do not have permission to do that.");
  await prisma.user.update({
    where: { id: user.id },
    data: { timezone: timezone.trim(), notificationPrefs: prefs as Prisma.InputJsonValue },
  });
  await logActivity({
    userId: user.id,
    action: "settings.preferences_updated",
    entityType: "User",
    entityId: user.id,
  });
}