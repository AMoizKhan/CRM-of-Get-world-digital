import { z } from "zod";

export const idSchema = z.string().trim().min(1);
export const optionalId = z.string().trim().optional().or(z.literal(""));

export const moneyField = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,2})?$/, "Enter an amount with up to 2 decimal places.");

export const optionalMoney = z
  .string()
  .trim()
  .regex(/^$|^\d+(\.\d{1,2})?$/, "Enter an amount with up to 2 decimal places.");

export const dateField = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid date.");
export const optionalDate = z.string().trim().regex(/^$|^\d{4}-\d{2}-\d{2}$/, "Choose a valid date.");

export const emailField = z.string().trim().email("Enter a valid email address.").max(200);
export const optionalEmail = z.union([z.literal(""), emailField]);

export function fieldErrors(error: z.ZodError) {
  const flattened = error.flatten().fieldErrors as Record<string, unknown>;
  const result: Record<string, string[]> = {};
  for (const [key, messages] of Object.entries(flattened)) {
    if (Array.isArray(messages) && messages.every((message) => typeof message === "string") && messages.length) {
      result[key] = messages;
    }
  }
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".");
    if (!key) continue;
    const messages = result[key] ?? [];
    if (!messages.includes(issue.message)) messages.push(issue.message);
    result[key] = messages;
  }
  return result;
}

export function validationFailure(error: z.ZodError) {
  const errors = fieldErrors(error);
  const messages = [...new Set(Object.values(errors).flat())];
  return {
    ok: false as const,
    error: messages.length ? messages.join(" ") : "Check the highlighted fields.",
    fieldErrors: errors,
  };
}
