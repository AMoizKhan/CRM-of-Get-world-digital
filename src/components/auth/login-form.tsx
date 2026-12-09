"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { loginAction } from "@/actions/auth";
import { toastFailure } from "@/lib/ui/toast-result";
import { Field, Input } from "@/components/ui/field";

export function LoginForm({ nextPath }: { nextPath?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        start(async () => {
          const result = await loginAction({
            email: String(form.get("email") || ""),
            password: String(form.get("password") || ""),
            next: nextPath,
          });
          if (result && !result.ok) {
            setError(result.error || "Could not sign in.");
            toastFailure(result, "Could not sign in.");
          }
        });
      }}
    >
      <Field label="Email" required>
        <Input name="email" type="email" autoComplete="email" required />
      </Field>
      <Field label="Password" required>
        <Input name="password" type="password" autoComplete="current-password" required />
      </Field>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <button disabled={pending} className="h-10 w-full rounded-lg bg-primary text-sm font-medium text-white hover:bg-primary-hover disabled:opacity-60">
        {pending ? "Signing in..." : "Sign in"}
      </button>
      <p className="text-center text-sm">
        <Link href="/forgot-password" className="text-primary hover:underline">
          Forgot password?
        </Link>
      </p>
    </form>
  );
}
