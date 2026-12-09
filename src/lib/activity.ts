import "server-only";
import { headers } from "next/headers";
import { prisma } from "@/lib/db";
import type { Prisma } from "../../generated/prisma/client";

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
  metadata?: Prisma.InputJsonValue;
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

export function safeError(error: unknown, fallback = "Something went wrong. Please try again.") {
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
