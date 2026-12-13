import "server-only";
import { headers } from "next/headers";
import { prisma } from "@/lib/db";
import type { Db } from "@/lib/db/types";

async function requestMeta() {
  try {
    const headerStore = await headers();
    const forwarded = headerStore.get("x-forwarded-for");
    return {
      requestId: headerStore.get("x-request-id"),
      ipAddress: forwarded?.split(",")[0]?.trim().slice(0, 64) ?? null,
    };
  } catch {
    return { requestId: null, ipAddress: null };
  }
}

export async function logActivity(input: {
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Db.InputJsonValue;
}) {
  const meta = await requestMeta();
  await prisma.activityLog.create({
    data: {
      userId: input.userId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      metadata: input.metadata,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    },
  });
}

function extractErrorMeta(error: unknown) {
  const err = error as {
    code?: unknown;
    message?: unknown;
    cause?: { code?: unknown; message?: unknown };
    meta?: { driverAdapterError?: { message?: unknown; cause?: { code?: unknown; message?: unknown } } };
  };
  const code = String(err?.code || err?.cause?.code || err?.meta?.driverAdapterError?.cause?.code || "");
  const combined = [
    err?.message,
    err?.cause?.message,
    err?.meta?.driverAdapterError?.message,
    err?.meta?.driverAdapterError?.cause?.message,
  ]
    .filter((part): part is string => typeof part === "string" && part.length > 0)
    .join(" | ");
  return { code, combined };
}

export function diagnoseServerError(error: unknown): { code: string; message: string } | null {
  const { code, combined } = extractErrorMeta(error);

  if (/DATABASE_URL is not set/i.test(combined)) {
    return {
      code: "ENV_DATABASE_URL_MISSING",
      message: "Database URL is not configured in environment variables.",
    };
  }
  if (/SESSION_PEPPER/i.test(combined)) {
    return {
      code: "ENV_SESSION_PEPPER_MISSING",
      message: "SESSION_PEPPER is missing or shorter than 16 characters in environment variables.",
    };
  }
  if (/MaxClientsInSessionMode|max clients|too many clients|53300/i.test(combined) || code === "P2024") {
    return {
      code: "DB_POOL_EXHAUSTED",
      message: "Database connection limit reached. Use the Supabase Transaction Pooler URL (port 6543) in Vercel.",
    };
  }
  if (/SELF_SIGNED_CERT|certificate|unable to verify the first certificate/i.test(combined)) {
    return {
      code: "DB_SSL_ERROR",
      message: "Database SSL handshake failed. Check the database SSL configuration.",
    };
  }
  if (
    code === "P1000" ||
    code === "28P01" ||
    /password authentication failed|Tenant or user not found|Authentication failed/i.test(combined)
  ) {
    return {
      code: "DB_AUTH_FAILED",
      message: "Database authentication failed. Check the Supabase pooler username and URL-encoded password in Vercel.",
    };
  }
  if (
    code === "P1001" ||
    code === "P1002" ||
    /Can't reach database server|DatabaseNotReachable|ECONNREFUSED|ENOTFOUND|ENETUNREACH|ETIMEDOUT|timeout expired/i.test(
      combined,
    )
  ) {
    return {
      code: "DB_UNREACHABLE",
      message: "Cannot reach the database server. Verify DATABASE_URL uses the Supabase IPv4 Pooler URL in Vercel.",
    };
  }
  if (
    code === "42P01" ||
    code === "42703" ||
    code === "P2021" ||
    code === "P2022" ||
    /does not exist in the current database|relation .* does not exist|column .* does not exist/i.test(combined)
  ) {
    return {
      code: "DB_SCHEMA_OUT_OF_DATE",
      message: "Database tables or columns are missing. Apply the SQL schema to your Supabase database.",
    };
  }
  if (/Invalid URL/i.test(combined)) {
    return {
      code: "DB_INVALID_URL",
      message: "DATABASE_URL format is invalid. Make sure special characters in the password (like + and &) are URL-encoded.",
    };
  }
  return null;
}

export function safeError(error: unknown, fallback = "Something went wrong. Please try again.") {
  const diagnosed = diagnoseServerError(error);
  if (diagnosed) {
    console.error(`[${diagnosed.code}]`, error);
    return diagnosed.message;
  }
  if (error instanceof Error) {
    const message = error.message.trim();
    const looksInternal = /prisma|invocation|invalid `|ECONN|password authentication|stack/i.test(message);
    if (!looksInternal && message.length > 0 && message.length < 200 && !message.includes("\n")) {
      return message;
    }
  }
  console.error(error);
  return fallback;
}
