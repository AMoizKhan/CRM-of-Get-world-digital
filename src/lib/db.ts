import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "../../generated/prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  prismaUrl?: string;
};

function pgPoolConfig(connectionString: string) {
  if (!connectionString.includes(".supabase.")) {
    return { connectionString };
  }
  try {
    const url = new URL(connectionString);
    url.searchParams.delete("sslmode");
    return { connectionString: url.toString(), ssl: { rejectUnauthorized: false } };
  } catch {
    return { connectionString, ssl: { rejectUnauthorized: false } };
  }
}

function createPrismaClient(connectionString: string) {
  const adapter = new PrismaPg(pgPoolConfig(connectionString));
  return new PrismaClient({ adapter });
}

function getPrismaClient() {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set.");
  }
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
