"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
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

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const password = String(new FormData(event.currentTarget).get("password") || "");
        start(async () => {
          const result = await resetPasswordAction({ token, password });
          if (!result.ok) {
            setError(result.error || "Could not reset the password.");
            toastFailure(result, "Could not reset the password.");
          } else {
            setError(null);
            setMessage(result.message || "Password updated.");
            toast.success(result.message || "Password updated.");
          }
        });
      }}
    >
      <Field label="New password" required>
        <Input name="password" type="password" minLength={4} placeholder="Minimum 4 characters" required />
      </Field>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {message ? <p className="text-sm text-success">{message}</p> : null}
      <button disabled={pending || !token} className="h-10 w-full rounded-lg bg-primary text-sm font-medium text-white disabled:opacity-60">
        {pending ? "Saving..." : "Update password"}
      </button>
      <p className="text-center text-sm">
        <Link href="/login" className="text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <AuthCard title="Choose a new password" subtitle="Reset links expire after one hour and can be used once.">
      <Suspense>
        <ResetForm />
      </Suspense>
    </AuthCard>
  );
}
