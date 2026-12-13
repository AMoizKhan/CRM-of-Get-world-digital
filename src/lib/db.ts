import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "../../generated/prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  prismaUrl?: string;
};

function isLocalhostUrl(url: string) {
  return /@(127\.0\.0\.1|localhost)(:|\/)/i.test(url);
}

function getDatabaseUrl() {
  const explicit = process.env.DATABASE_URL?.trim();
  const vercelPostgres =
    process.env.POSTGRES_PRISMA_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    process.env.POSTGRES_URL_NON_POOLING?.trim();

  if (process.env.VERCEL && vercelPostgres) {
    const staleLocal = !explicit || isLocalhostUrl(explicit);
    const staleNeonWithSupabase =
      Boolean(explicit && /neon\.tech/i.test(explicit)) && vercelPostgres.includes(".supabase.");
    if (staleLocal || staleNeonWithSupabase) {
      return vercelPostgres;
    }
  }

  const url = explicit || vercelPostgres;
  if (!url) throw new Error("DATABASE_URL is not set.");
  return url;
}

function stripSslMode(connectionString: string) {
  try {
    const parsed = new URL(connectionString);
    parsed.searchParams.delete("sslmode");
    return parsed.toString();
  } catch {
    return connectionString
      .replace(/([?&])sslmode=[^&]*&?/i, "$1")
      .replace(/[?&]$/, "");
  }
}

function buildPoolConfig(connectionString: string) {
  const base = {
    max: process.env.VERCEL ? 1 : 10,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000,
  };
  const needsRelaxedSsl =
    connectionString.includes(".supabase.") || connectionString.includes(".pooler.");
  if (!needsRelaxedSsl) {
    return { connectionString, ...base };
  }
  return {
    connectionString: stripSslMode(connectionString),
    ssl: { rejectUnauthorized: false },
    ...base,
  };
}

function getPrismaClient() {
  const url = getDatabaseUrl();
  if (globalForPrisma.prisma && globalForPrisma.prismaUrl === url) {
    return globalForPrisma.prisma;
  }
  const client = new PrismaClient({
    adapter: new PrismaPg(buildPoolConfig(url)),
    transactionOptions: { maxWait: 10_000, timeout: 15_000 },
  });
  globalForPrisma.prisma = client;
  globalForPrisma.prismaUrl = url;
  return client;
}

export const prisma = getPrismaClient();

type Db = PrismaClient | Prisma.TransactionClient;

export async function nextSequence(db: Db, key: string, prefix: string) {
  const row = await db.numberSequence.upsert({
    where: { key },
    create: { key, value: 1 },
    update: { value: { increment: 1 } },
  });
  return `${prefix}-${String(row.value).padStart(4, "0")}`;
}
