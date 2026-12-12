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

function resolveDatabaseUrl() {
  const explicit = process.env.DATABASE_URL?.trim();
  const vercelPostgres =
    process.env.POSTGRES_PRISMA_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    process.env.POSTGRES_URL_NON_POOLING?.trim();

  if (process.env.VERCEL && vercelPostgres && (!explicit || isLocalhostUrl(explicit))) {
    return vercelPostgres;
  }

  const chosen = explicit || vercelPostgres;
  if (!chosen) {
    throw new Error("DATABASE_URL is not set.");
  }
  return chosen;
}

function pgPoolConfig(connectionString: string) {
  const poolDefaults = {
    max: process.env.VERCEL ? 3 : 10,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000,
  };

  if (!connectionString.includes(".supabase.")) {
    return { connectionString, ...poolDefaults };
  }
  try {
    const url = new URL(connectionString);
    url.searchParams.delete("sslmode");
    return {
      connectionString: url.toString(),
      ssl: { rejectUnauthorized: false },
      ...poolDefaults,
    };
  } catch {
    return {
      connectionString,
      ssl: { rejectUnauthorized: false },
      ...poolDefaults,
    };
  }
}

function createPrismaClient(connectionString: string) {
  const adapter = new PrismaPg(pgPoolConfig(connectionString));
  return new PrismaClient({ adapter });
}

function getPrismaClient() {
  const connectionString = resolveDatabaseUrl();
  if (globalForPrisma.prisma && globalForPrisma.prismaUrl === connectionString) {
    return globalForPrisma.prisma;
  }
  const client = createPrismaClient(connectionString);
  if (process.env.NODE_ENV !== "production") {
    globalForPrisma.prisma = client;
    globalForPrisma.prismaUrl = connectionString;
  }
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
