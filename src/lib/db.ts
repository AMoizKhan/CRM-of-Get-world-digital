import "server-only";
import { Pool } from "pg";
import { createPgDbClient } from "./db/engine";
import { MODELS } from "./db/schema";
import type { DbClient } from "./db/types";

const MODEL_SIGNATURE = Object.keys(MODELS).join(",");

const globalForDb = globalThis as unknown as {
  dbPool?: Pool;
  dbClient?: DbClient;
  dbUrl?: string;
  dbSchemaSig?: string;
};

function isLocalhostUrl(url: string) {
  return /@(127\.0\.0\.1|localhost)(:|\/)/i.test(url);
}

export function getDatabaseUrl() {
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

export function buildPoolConfig(connectionString: string) {
  const base = {
    max: process.env.VERCEL ? 5 : 10,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 15_000,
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

function getDbClient(): DbClient {
  const url = getDatabaseUrl();
  if (
    globalForDb.dbClient &&
    globalForDb.dbUrl === url &&
    globalForDb.dbSchemaSig === MODEL_SIGNATURE
  ) {
    return globalForDb.dbClient;
  }
  const pool =
    globalForDb.dbPool && globalForDb.dbUrl === url
      ? globalForDb.dbPool
      : new Pool(buildPoolConfig(url));
  const client = createPgDbClient(pool);
  globalForDb.dbPool = pool;
  globalForDb.dbClient = client;
  globalForDb.dbUrl = url;
  globalForDb.dbSchemaSig = MODEL_SIGNATURE;
  return client;
}

export const db: DbClient = new Proxy({} as DbClient, {
  get(_target, prop) {
    const client = getDbClient();
    const value = Reflect.get(client, prop);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
export const prisma = db;

export async function nextSequence(client: DbClient, key: string, prefix: string) {
  const row = await client.numberSequence.upsert({
    where: { key },
    create: { key, value: 1 },
    update: { value: { increment: 1 } },
  });
  return `${prefix}-${String(row.value).padStart(4, "0")}`;
}
