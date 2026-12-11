"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { logActivity, safeError } from "@/lib/activity";
import { DIRECT_ADMIN_ID, isDirectAdminCredentials } from "@/lib/auth/direct-admin";
import { hashPassword, passwordError, verifyPassword } from "@/lib/auth/password";
import { assertLoginAllowed, lockoutMessage, recordLoginAttempt } from "@/lib/auth/rate-limit";
import {
  clientIp,
  createDirectAdminSession,
  createSession,
  destroySession,
  getCurrentUser,
  safeNextPath,
} from "@/lib/auth/session";
import { hashToken, newToken } from "@/lib/auth/tokens";
import { validationFailure } from "@/lib/validation/common";
import { forgotSchema, loginSchema, resetSchema } from "@/lib/validation/schemas";
import { sendMail } from "@/lib/email";
import type { ActionResult } from "@/types/auth";

export async function loginAction(input: unknown): Promise<ActionResult> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const email = parsed.data.email.toLowerCase();
  const directMatch = isDirectAdminCredentials(email, parsed.data.password);

  if (directMatch && !process.env.DATABASE_URL?.trim()) {
    await createDirectAdminSession();
    redirect(safeNextPath(parsed.data.next));
  }

  try {
    const headerStore = await headers();
    const ip = clientIp(headerStore);
    const limited = await assertLoginAllowed(email, ip);
    if (limited) return { ok: false, error: limited };

    const user = await prisma.user.findUnique({ where: { email } });
    const generic = "Email or password is incorrect.";
    if (!user || user.deletedAt || user.status !== "ACTIVE") {
      if (directMatch) {
        await createDirectAdminSession();
      } else {
        await recordLoginAttempt(email, ip);
        return { ok: false, error: generic };
      }
    } else {
      const locked = lockoutMessage(user.lockedUntil);
      if (locked) return { ok: false, error: locked };

      const valid = await verifyPassword(parsed.data.password, user.passwordHash);
      if (!valid) {
        if (directMatch) {
          await createDirectAdminSession();
        } else {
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
      } else {
        await prisma.user.update({
          where: { id: user.id },
          data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
        });
        await createSession(user.id);
        await logActivity({ userId: user.id, action: "user.login", entityType: "User", entityId: user.id });
      }
    }
  } catch (error) {
    if (directMatch) {
      await createDirectAdminSession();
    } else {
      return { ok: false, error: safeError(error) };
    }
  }

  redirect(safeNextPath(parsed.data.next));
}

export async function logoutAction() {
  const user = await getCurrentUser();
  if (user && user.id !== DIRECT_ADMIN_ID) {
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

    const user = await prisma.user.findUnique({ where: { email } });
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
      const origin = process.env.APP_URL || headerStore.get("origin") || "http://localhost:3000";
      const link = `${origin}/reset-password?token=${token}`;
      await sendMail({
        to: user.email,
        subject: "Reset your GetWorld Digital CRM password",
        text: `Use this link within 1 hour to choose a new password:\n\n${link}\n\nIf you did not ask for this, you can ignore the email.`,
      });
      if (process.env.NODE_ENV !== "production" && !process.env.SMTP_HOST) {
        console.info(`Password reset link for ${user.email}: ${link}`);
      }
    }

    return { ok: true, message: "If an account exists for that email, password reset instructions have been sent." };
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
    await prisma.$transaction([
      prisma.user.update({
        where: { id: record.userId },
        data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null },
      }),
      prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      prisma.userSession.deleteMany({ where: { userId: record.userId } }),
    ]);
    await logActivity({ userId: record.userId, action: "user.password_reset", entityType: "User", entityId: record.userId });
    return { ok: true, message: "Password updated. You can sign in now." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}
