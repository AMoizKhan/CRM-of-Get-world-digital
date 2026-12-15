"use client";

import Link from "next/link";
import { Suspense, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "@/components/ui/toaster";
import { resetPasswordAction } from "@/actions/auth";
import { toastFailure } from "@/lib/ui/toast-result";
import { AuthCard } from "@/components/auth/auth-card";
import { Field, Input } from "@/components/ui/field";

function ResetForm() {
  const params = useSearchParams();
  const token = params.get("token") || "";
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!token) {
    return (
      <div className="space-y-4">
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          This password link is missing or incomplete. Request a fresh link to continue.
        </p>
        <Link
          href="/forgot-password"
          className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-primary text-sm font-medium text-white"
        >
          Request new reset link
        </Link>
        <p className="text-center text-sm">
          <Link href="/login" className="text-primary hover:underline">
            Back to sign in
          </Link>
        </p>
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const password = String(form.get("password") || "");
        const confirm = String(form.get("confirmPassword") || "");
        if (password !== confirm) {
          setError("Passwords do not match.");
          return;
        }
        start(async () => {
          const result = await resetPasswordAction({ token, password });
          if (!result.ok) {
            setError(result.error || "Could not update the password.");
            toastFailure(result, "Could not update the password.");
          } else {
            setError(null);
            setMessage(result.message || "Password saved. You can sign in now.");
            toast.success(result.message || "Password saved.");
          }
        });
      }}
    >
      <Field label="New password" required>
        <Input name="password" type="password" minLength={4} placeholder="Minimum 4 characters" required />
      </Field>
      <Field label="Confirm new password" required>
        <Input name="confirmPassword" type="password" minLength={4} placeholder="Re-enter password" required />
      </Field>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {message ? (
        <div className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <p>{message}</p>
          <Link
            href="/login"
            className="inline-flex h-9 w-full items-center justify-center rounded-lg bg-primary text-xs font-semibold text-white"
          >
            Continue to Sign In
          </Link>
        </div>
      ) : (
        <button
          disabled={pending}
          className="h-10 w-full rounded-lg bg-primary text-sm font-medium text-white disabled:opacity-60"
        >
          {pending ? "Saving..." : "Save new password"}
        </button>
      )}
      <p className="text-center text-sm">
        <Link href="/login" className="text-primary hover:underline">
          Back to sign in
        </Link>
      </p>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <AuthCard
      title="Set your new password"
      subtitle="Enter a new password for your GetWorld Digital CRM account."
    >
      <Suspense>
        <ResetForm />
      </Suspense>
    </AuthCard>
  );
}
