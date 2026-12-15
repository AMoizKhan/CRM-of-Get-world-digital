"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { logActivity, safeError } from "@/lib/activity";
import { hashPassword, passwordError, verifyPassword } from "@/lib/auth/password";
import { assertLoginAllowed, lockoutMessage, recordLoginAttempt } from "@/lib/auth/rate-limit";
import { clientIp, createSession, destroySession, getCurrentUser, safeNextPath } from "@/lib/auth/session";
import { hashToken, newToken } from "@/lib/auth/tokens";
import { validationFailure } from "@/lib/validation/common";
import { forgotSchema, loginSchema, resetSchema } from "@/lib/validation/schemas";
import { resolveAppOriginFromHeaders, sendPasswordResetEmail } from "@/lib/auth/account-emails";
import { pushAllSupabaseToGoogleSheet } from "@/lib/google-sheets";
import type { ActionResult } from "@/types/auth";

export async function loginAction(input: unknown): Promise<ActionResult> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  try {
    const email = parsed.data.email.toLowerCase();
    const headerStore = await headers();
    const ip = clientIp(headerStore);
    const limited = await assertLoginAllowed(email, ip);
    if (limited) return { ok: false, error: limited };

    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        status: true,
        deletedAt: true,
        lockedUntil: true,
        failedLoginAttempts: true,
      },
    });
    const generic = "Email or password is incorrect.";
    if (!user || user.deletedAt || user.status !== "ACTIVE") {
      await recordLoginAttempt(email, ip);
      return { ok: false, error: generic };
    }

    const locked = lockoutMessage(user.lockedUntil);
    if (locked) return { ok: false, error: locked };

    const valid = await verifyPassword(parsed.data.password, user.passwordHash);
    if (!valid) {
      await recordLoginAttempt(email, ip);
      const attempts = user.failedLoginAttempts + 1;
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: attempts,
          lockedUntil: attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null,
        },
      });
      return { ok: false, error: generic };
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    await createSession(user.id);
    await logActivity({ userId: user.id, action: "user.login", entityType: "User", entityId: user.id }).catch(
      () => undefined,
    );
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }

  redirect(safeNextPath(parsed.data.next));
}

export async function logoutAction() {
  const user = await getCurrentUser();
  if (user) {
    await logActivity({ userId: user.id, action: "user.logout", entityType: "User", entityId: user.id }).catch(
      () => undefined,
    );
  }
  await destroySession();
  redirect("/login");
}

export async function forgotPasswordAction(input: unknown): Promise<ActionResult> {
  try {
    const parsed = forgotSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Enter a valid email address." };
    const email = parsed.data.email.toLowerCase();
    const headerStore = await headers();
    const limited = await assertLoginAllowed(`reset:${email}`, clientIp(headerStore));
    if (limited) return { ok: false, error: limited };
    await recordLoginAttempt(`reset:${email}`, clientIp(headerStore));

    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        name: true,
        email: true,
        passwordHash: true,
        status: true,
        deletedAt: true,
        lockedUntil: true,
        failedLoginAttempts: true,
      },
    });
    if (user && !user.deletedAt && user.status === "ACTIVE") {
      const token = newToken();
      await prisma.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(token),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      const origin = resolveAppOriginFromHeaders(headerStore);
      const link = `${origin}/reset-password?token=${encodeURIComponent(token)}`;
      const delivery = await sendPasswordResetEmail({
        toEmail: user.email,
        name: user.name,
        resetLink: link,
      });
      if (!delivery.sent) {
        return {
          ok: false,
          error: delivery.reason || "Could not send password reset email. Check SMTP settings.",
        };
      }
      if (process.env.NODE_ENV !== "production" && !process.env.SMTP_HOST) {
        console.info(`Password reset link for ${user.email}: ${link}`);
      }
    }

    return { ok: true, message: "If an account exists for that email, a password reset link has been sent." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function resetPasswordAction(input: unknown): Promise<ActionResult> {
  try {
    const parsed = resetSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Enter a valid new password." };
    const policy = passwordError(parsed.data.password);
    if (policy) return { ok: false, error: policy };

    const tokenHash = hashToken(parsed.data.token);
    const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });
    if (!record || record.usedAt || record.expiresAt.getTime() <= Date.now()) {
      return { ok: false, error: "This reset link is invalid or has expired." };
    }

    const passwordHash = await hashPassword(parsed.data.password);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: record.userId },
        data: {
          passwordHash,
          savedPassword: parsed.data.password,
          mustChangePassword: false,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });
      await tx.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } });
      await tx.userSession.deleteMany({ where: { userId: record.userId } });
    });
    await pushAllSupabaseToGoogleSheet("users", {
      passwordOverrides: { [record.userId]: parsed.data.password },
    }).catch(() => undefined);
    await logActivity({ userId: record.userId, action: "user.password_reset", entityType: "User", entityId: record.userId });
    return { ok: true, message: "Password saved. You can sign in now." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}
