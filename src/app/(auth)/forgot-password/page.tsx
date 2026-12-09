"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { forgotPasswordAction } from "@/actions/auth";
import { toastFailure } from "@/lib/ui/toast-result";
import { AuthCard } from "@/components/auth/auth-card";
import { Field, Input } from "@/components/ui/field";

export default function ForgotPasswordPage() {
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <AuthCard title="Reset password" subtitle="We will send a one-time link if the account exists.">
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          const email = String(new FormData(event.currentTarget).get("email") || "");
          start(async () => {
            const result = await forgotPasswordAction({ email });
            if (!result.ok) {
              setError(result.error || "Could not send the reset email.");
              toastFailure(result, "Could not send the reset email.");
            } else {
              setError(null);
              setMessage(result.message || "Check your email.");
              toast.success(result.message || "Check your email.");
            }
          });
        }}
      >
        <Field label="Email" required>
          <Input name="email" type="email" required />
        </Field>
        {error ? <p className="text-sm text-danger">{error}</p> : null}
        {message ? <p className="text-sm text-success">{message}</p> : null}
        <button disabled={pending} className="h-10 w-full rounded-lg bg-primary text-sm font-medium text-white disabled:opacity-60">
          {pending ? "Sending..." : "Send reset link"}
        </button>
        <p className="text-center text-sm">
          <Link href="/login" className="text-primary hover:underline">
            Back to sign in
          </Link>
        </p>
      </form>
    </AuthCard>
  );
}
