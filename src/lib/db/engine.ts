import crypto from "crypto";
import Decimal from "decimal.js";
import type { Pool, PoolClient, QueryResult } from "pg";
import { MODELS, type ModelKey, type ModelSpec } from "./schema";
import { JSON_NULL, type DbClient, type ModelDelegate } from "./types";

type Queryable = Pick<Pool, "query"> | Pick<PoolClient, "query">;

class ParamBag {
  values: unknown[] = [];
  add(value: unknown): string {
    this.values.push(normalizeParam(value));
    return `$${this.values.length}`;
  }
}

function normalizeParam(value: unknown): unknown {
  if (value === JSON_NULL) return null;
  if (value instanceof Decimal) return value.toString();
  return value;
}

function normalizeWriteValue(spec: ModelSpec, col: string, value: unknown): unknown {
  if (value === JSON_NULL || value === null) return null;
  if (spec.jsonColumns?.includes(col)) {
    return JSON.stringify(value);
  }
  if (value instanceof Decimal) return value.toString();
  return value;
}

function qIdent(name: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw new Error(`Invalid SQL identifier: ${name}`);
  }
  return `"${name}"`;
}

let aliasSeq = 0;
function nextAlias(prefix = "t"): string {
  aliasSeq = (aliasSeq + 1) % 100000;
  return `${prefix}${aliasSeq}`;
}

function escapeLike(str: string): string {
  return str.replace(/[\\%_]/g, "\\$&");
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return (
    typeof val === "object" &&
    val !== null &&
    !Array.isArray(val) &&
    !(val instanceof Date) &&
    !(val instanceof Decimal)
  );
}

function expandWhere(spec: ModelSpec, where: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(where)) {
    if (val === undefined) continue;
    if (spec.compoundKeys?.[key] && isPlainObject(val)) {
      for (const part of spec.compoundKeys[key]) {
        out[part] = val[part];
      }
    } else {
      out[key] = val;
    }
  }
  return out;
}

function buildWhere(
  spec: ModelSpec,
  rawWhere: Record<string, unknown> | undefined,
  alias: string,
  params: ParamBag,
): string {
  if (!rawWhere) return "TRUE";
  const where = expandWhere(spec, rawWhere);
  const parts: string[] = [];

  for (const [key, val] of Object.entries(where)) {
    if (val === undefined) continue;

    if (key === "AND") {
      const items = Array.isArray(val) ? val : [val];
      const sub = items
        .filter((item): item is Record<string, unknown> => isPlainObject(item))
        .map((item) => buildWhere(spec, item, alias, params))
        .filter((s) => s !== "TRUE");
      if (sub.length > 0) parts.push(`(${sub.join(" AND ")})`);
      continue;
    }

    if (key === "OR") {
      const items = Array.isArray(val) ? val : [val];
      const sub = items
        .filter((item): item is Record<string, unknown> => isPlainObject(item))
        .map((item) => buildWhere(spec, item, alias, params));
      if (sub.length > 0) parts.push(`(${sub.join(" OR ")})`);
      continue;
    }

    if (key === "NOT") {
      const items = Array.isArray(val) ? val : [val];
      const sub = items
        .filter((item): item is Record<string, unknown> => isPlainObject(item))
        .map((item) => `NOT (${buildWhere(spec, item, alias, params)})`);
      if (sub.length > 0) parts.push(`(${sub.join(" AND ")})`);
      continue;
    }

    const relation = spec.relations[key];
    if (relation) {
      const targetSpec = MODELS[relation.target];
      const subAlias = nextAlias("r");
      if (relation.kind === "belongsTo") {
        const targetCol = relation.targetField || "id";
        if (val === null) {
          parts.push(`${qIdent(alias)}.${qIdent(relation.fk)} IS NULL`);
        } else if (isPlainObject(val)) {
          const inner = "is" in val ? (val.is as Record<string, unknown> | null) : val;
          if (inner === null) {
            parts.push(`${qIdent(alias)}.${qIdent(relation.fk)} IS NULL`);
          } else {
            const cond = buildWhere(targetSpec, inner, subAlias, params);
            parts.push(
              `EXISTS (SELECT 1 FROM ${qIdent(targetSpec.table)} AS ${qIdent(subAlias)} WHERE ${qIdent(subAlias)}.${qIdent(targetCol)} = ${qIdent(alias)}.${qIdent(relation.fk)} AND (${cond}))`,
            );
          }
        }
      } else {
        const localCol = relation.localField || "id";
        if (val === null) {
          parts.push(
            `NOT EXISTS (SELECT 1 FROM ${qIdent(targetSpec.table)} AS ${qIdent(subAlias)} WHERE ${qIdent(subAlias)}.${qIdent(relation.fk)} = ${qIdent(alias)}.${qIdent(localCol)})`,
          );
        } else if (isPlainObject(val)) {
          if (isPlainObject(val.some)) {
            const cond = buildWhere(targetSpec, val.some, subAlias, params);
            parts.push(
              `EXISTS (SELECT 1 FROM ${qIdent(targetSpec.table)} AS ${qIdent(subAlias)} WHERE ${qIdent(subAlias)}.${qIdent(relation.fk)} = ${qIdent(alias)}.${qIdent(localCol)} AND (${cond}))`,
            );
          }
          if (isPlainObject(val.none)) {
            const cond = buildWhere(targetSpec, val.none, subAlias, params);
            parts.push(
              `NOT EXISTS (SELECT 1 FROM ${qIdent(targetSpec.table)} AS ${qIdent(subAlias)} WHERE ${qIdent(subAlias)}.${qIdent(relation.fk)} = ${qIdent(alias)}.${qIdent(localCol)} AND (${cond}))`,
            );
          }
          if (isPlainObject(val.is)) {
            const cond = buildWhere(targetSpec, val.is, subAlias, params);
            parts.push(
              `EXISTS (SELECT 1 FROM ${qIdent(targetSpec.table)} AS ${qIdent(subAlias)} WHERE ${qIdent(subAlias)}.${qIdent(relation.fk)} = ${qIdent(alias)}.${qIdent(localCol)} AND (${cond}))`,
            );
          }
        }
      }
      continue;
    }

    if (!spec.columns.includes(key)) {
      throw new Error(`Unknown column "${key}" on table "${spec.table}".`);
    }

    const colSql = `${qIdent(alias)}.${qIdent(key)}`;

    if (val === null) {
      parts.push(`${colSql} IS NULL`);
      continue;
    }

    if (isPlainObject(val)) {
      const modeInsensitive = val.mode === "insensitive";
      if ("equals" in val) {
        parts.push(val.equals === null ? `${colSql} IS NULL` : `${colSql} = ${params.add(val.equals)}`);
      }
      if ("not" in val) {
        if (val.not === null) {
          parts.push(`${colSql} IS NOT NULL`);
        } else if (isPlainObject(val.not)) {
          parts.push(`NOT (${buildWhere(spec, { [key]: val.not }, alias, params)})`);
        } else {
          parts.push(`${colSql} <> ${params.add(val.not)}`);
        }
      }
      if (Array.isArray(val.in)) {
        if (val.in.length === 0) {
          parts.push("FALSE");
        } else {
          const placeholders = val.in.map((item) => params.add(item)).join(", ");
          parts.push(`${colSql} IN (${placeholders})`);
        }
      }
      if (Array.isArray(val.notIn)) {
        if (val.notIn.length > 0) {
          const placeholders = val.notIn.map((item) => params.add(item)).join(", ");
          parts.push(`${colSql} NOT IN (${placeholders})`);
        }
      }
      if (typeof val.contains === "string") {
        const op = modeInsensitive ? "ILIKE" : "LIKE";
        parts.push(`${colSql} ${op} ${params.add(`%${escapeLike(val.contains)}%`)} ESCAPE '\\'`);
      }
      if (typeof val.startsWith === "string") {
        const op = modeInsensitive ? "ILIKE" : "LIKE";
        parts.push(`${colSql} ${op} ${params.add(`${escapeLike(val.startsWith)}%`)} ESCAPE '\\'`);
      }
      if (typeof val.endsWith === "string") {
        const op = modeInsensitive ? "ILIKE" : "LIKE";
        parts.push(`${colSql} ${op} ${params.add(`%${escapeLike(val.endsWith)}`)} ESCAPE '\\'`);
      }
      if ("gt" in val && val.gt !== undefined) parts.push(`${colSql} > ${params.add(val.gt)}`);
      if ("gte" in val && val.gte !== undefined) parts.push(`${colSql} >= ${params.add(val.gte)}`);
      if ("lt" in val && val.lt !== undefined) parts.push(`${colSql} < ${params.add(val.lt)}`);
      if ("lte" in val && val.lte !== undefined) parts.push(`${colSql} <= ${params.add(val.lte)}`);
      continue;
    }

    parts.push(`${colSql} = ${params.add(val)}`);
  }

  return parts.length > 0 ? parts.join(" AND ") : "TRUE";
}

function buildOrderBy(
  spec: ModelSpec,
  orderBy: Record<string, "asc" | "desc"> | Array<Record<string, "asc" | "desc">> | undefined,
  alias: string,
): string {
  if (!orderBy) return "";
  const list = Array.isArray(orderBy) ? orderBy : [orderBy];
  const clauses: string[] = [];
  for (const item of list) {
    for (const [col, dir] of Object.entries(item)) {
      if (!spec.columns.includes(col)) continue;
      const sqlDir = String(dir).toLowerCase() === "desc" ? "DESC" : "ASC";
      clauses.push(`${qIdent(alias)}.${qIdent(col)} ${sqlDir}`);
    }
  }
  return clauses.length > 0 ? ` ORDER BY ${clauses.join(", ")}` : "";
}

function hydrateScalars(spec: ModelSpec, row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  if (spec.decimalColumns) {
    for (const col of spec.decimalColumns) {
      if (col in out && out[col] !== null && out[col] !== undefined) {
        out[col] = new Decimal(String(out[col]));
      }
    }
  }
  return out;
}

function requiredScalarColumns(
  spec: ModelSpec,
  select?: Record<string, unknown>,
  include?: Record<string, unknown>,
): string[] {
  if (!select) return spec.columns;
  const cols = new Set<string>();
  for (const [key, val] of Object.entries(select)) {
    if (!val) continue;
    if (spec.columns.includes(key)) {
      cols.add(key);
    } else if (spec.relations[key]) {
      const rel = spec.relations[key];
      if (rel.kind === "belongsTo") cols.add(rel.fk);
      else cols.add(rel.localField || "id");
    } else if (key === "_count") {
      for (const pkCol of spec.pk) cols.add(pkCol);
    }
  }
  if (include) {
    for (const key of Object.keys(include)) {
      const rel = spec.relations[key];
      if (!rel) continue;
      if (rel.kind === "belongsTo") cols.add(rel.fk);
      else cols.add(rel.localField || "id");
    }
  }
  if (cols.size === 0) {
    for (const pkCol of spec.pk) cols.add(pkCol);
  }
  return [...cols];
}

async function hydrateRelations(
  runner: Queryable,
  spec: ModelSpec,
  rows: Record<string, unknown>[],
  select?: Record<string, unknown>,
  include?: Record<string, unknown>,
): Promise<Record<string, unknown>[]> {
  if (rows.length === 0) return [];

  const relRequests: Record<string, unknown> = {};
  let countReq: Record<string, boolean> | null = null;

  const source = select ?? include;
  if (source) {
    for (const [key, val] of Object.entries(source)) {
      if (!val) continue;
      if (key === "_count" && isPlainObject(val) && isPlainObject(val.select)) {
        countReq = val.select as Record<string, boolean>;
      } else if (spec.relations[key]) {
        relRequests[key] = val;
      }
    }
  }

  for (const [relName, relArg] of Object.entries(relRequests)) {
    const rel = spec.relations[relName];
    const childArgs = isPlainObject(relArg) ? relArg : {};

    if (rel.kind === "belongsTo") {
      const targetCol = rel.targetField || "id";
      const ids = [...new Set(rows.map((r) => r[rel.fk]).filter((v) => v !== null && v !== undefined))];
      if (ids.length === 0) {
        for (const r of rows) r[relName] = null;
        continue;
      }
      const childSelect = isPlainObject(childArgs.select)
        ? { ...childArgs.select, [targetCol]: true }
        : undefined;
      const children = await runFindMany(runner, rel.target, {
        where: { [targetCol]: { in: ids } },
        select: childSelect,
        include: isPlainObject(childArgs.include) ? childArgs.include : undefined,
      });
      const map = new Map<unknown, Record<string, unknown>>();
      for (const child of children) {
        const keyVal = child[targetCol];
        if (isPlainObject(childArgs.select) && !childArgs.select[targetCol]) {
          const trimmed = { ...child };
          delete trimmed[targetCol];
          map.set(keyVal, trimmed);
        } else {
          map.set(keyVal, child);
        }
      }
      for (const r of rows) {
        const fkVal = r[rel.fk];
        r[relName] = fkVal !== null && fkVal !== undefined ? (map.get(fkVal) ?? null) : null;
      }
    } else {
      const localCol = rel.localField || "id";
      const localIds = [...new Set(rows.map((r) => r[localCol]).filter((v) => v !== null && v !== undefined))];
      if (localIds.length === 0) {
        for (const r of rows) r[relName] = rel.kind === "hasOne" ? null : [];
        continue;
      }

      if (typeof childArgs.take === "number" && rows.length > 1) {
        for (const r of rows) {
          const parentId = r[localCol];
          const childWhere = isPlainObject(childArgs.where)
            ? { AND: [{ [rel.fk]: parentId }, childArgs.where] }
            : { [rel.fk]: parentId };
          const items = await runFindMany(runner, rel.target, {
            where: childWhere,
            orderBy: childArgs.orderBy,
            take: childArgs.take,
            skip: childArgs.skip,
            select: isPlainObject(childArgs.select) ? childArgs.select : undefined,
            include: isPlainObject(childArgs.include) ? childArgs.include : undefined,
          });
          r[relName] = rel.kind === "hasOne" ? (items[0] ?? null) : items;
        }
      } else {
        const childWhere = isPlainObject(childArgs.where)
          ? { AND: [{ [rel.fk]: { in: localIds } }, childArgs.where] }
          : { [rel.fk]: { in: localIds } };
        const childSelect = isPlainObject(childArgs.select)
          ? { ...childArgs.select, [rel.fk]: true }
          : undefined;
        const children = await runFindMany(runner, rel.target, {
          where: childWhere,
          orderBy: childArgs.orderBy,
          take: typeof childArgs.take === "number" ? childArgs.take : undefined,
          skip: typeof childArgs.skip === "number" ? childArgs.skip : undefined,
          select: childSelect,
          include: isPlainObject(childArgs.include) ? childArgs.include : undefined,
        });
        const grouped = new Map<unknown, Record<string, unknown>[]>();
        for (const child of children) {
          const fkVal = child[rel.fk];
          const bucket = grouped.get(fkVal) ?? [];
          if (isPlainObject(childArgs.select) && !childArgs.select[rel.fk]) {
            const trimmed = { ...child };
            delete trimmed[rel.fk];
            bucket.push(trimmed);
          } else {
            bucket.push(child);
          }
          grouped.set(fkVal, bucket);
        }
        for (const r of rows) {
          const items = grouped.get(r[localCol]) ?? [];
          r[relName] = rel.kind === "hasOne" ? (items[0] ?? null) : items;
        }
      }
    }
  }

  if (countReq) {
    for (const r of rows) r._count = {};
    for (const [relName, enabled] of Object.entries(countReq)) {
      if (!enabled) continue;
      const rel = spec.relations[relName];
      if (!rel || rel.kind === "belongsTo") continue;
      const targetSpec = MODELS[rel.target];
      const localCol = rel.localField || "id";
      const localIds = [...new Set(rows.map((r) => r[localCol]).filter((v) => v !== null && v !== undefined))];
      const counts = new Map<unknown, number>();
      if (localIds.length > 0) {
        const params = new ParamBag();
        const placeholders = localIds.map((id) => params.add(id)).join(", ");
        const sql = `SELECT ${qIdent(rel.fk)} AS "_k", COUNT(*)::int AS "_c" FROM ${qIdent(targetSpec.table)} WHERE ${qIdent(rel.fk)} IN (${placeholders}) GROUP BY ${qIdent(rel.fk)}`;
        const res = await runner.query(sql, params.values);
        for (const item of res.rows as Array<{ _k: unknown; _c: number }>) {
          counts.set(item._k, Number(item._c));
        }
      }
      for (const r of rows) {
        (r._count as Record<string, number>)[relName] = counts.get(r[localCol]) ?? 0;
      }
    }
  }

  if (select) {
    return rows.map((row) => {
      const picked: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(select)) {
        if (val) picked[key] = row[key];
      }
      return picked;
    });
  }

  return rows;
}

async function runFindMany(
  runner: Queryable,
  modelKey: ModelKey,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  args: Record<string, any> = {},
): Promise<Record<string, unknown>[]> {
  const spec = MODELS[modelKey];
  const alias = nextAlias("t");
  const params = new ParamBag();
  const cols = requiredScalarColumns(spec, args.select, args.include);
  const colList = cols.map((c) => `${qIdent(alias)}.${qIdent(c)}`).join(", ");
  const whereSql = buildWhere(spec, args.where, alias, params);
  const orderSql = buildOrderBy(spec, args.orderBy, alias);
  let limitSql = "";
  if (typeof args.take === "number") limitSql += ` LIMIT ${params.add(args.take)}`;
  if (typeof args.skip === "number") limitSql += ` OFFSET ${params.add(args.skip)}`;

  const sql = `SELECT ${colList} FROM ${qIdent(spec.table)} AS ${qIdent(alias)} WHERE ${whereSql}${orderSql}${limitSql}`;
  const res = await runner.query(sql, params.values);
  const rows = (res.rows as Record<string, unknown>[]).map((r) => hydrateScalars(spec, r));
  return hydrateRelations(runner, spec, rows, args.select, args.include);
}

async function runCreate(
  runner: Queryable,
  modelKey: ModelKey,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  args: Record<string, any>,
): Promise<Record<string, unknown>> {
  const spec = MODELS[modelKey];
  const rawData = (args.data ?? {}) as Record<string, unknown>;
  const now = new Date();
  const scalarData: Record<string, unknown> = { ...(spec.defaults ?? {}) };
  const nestedCreates: Array<{ relName: string; items: Record<string, unknown>[] }> = [];

  if (spec.autoId && !rawData.id) {
    scalarData.id = crypto.randomUUID();
  }
  if (spec.hasCreatedAt && !rawData.createdAt) scalarData.createdAt = now;
  if (spec.hasUpdatedAt && !rawData.updatedAt) scalarData.updatedAt = now;

  for (const [key, val] of Object.entries(rawData)) {
    if (val === undefined) continue;
    if (spec.relations[key]) {
      if (isPlainObject(val) && Array.isArray(val.create)) {
        nestedCreates.push({ relName: key, items: val.create as Record<string, unknown>[] });
      }
      continue;
    }
    if (!spec.columns.includes(key)) continue;
    scalarData[key] = normalizeWriteValue(spec, key, val);
  }

  const cols = Object.keys(scalarData);
  const params = new ParamBag();
  const colList = cols.map(qIdent).join(", ");
  const valList = cols.map((c) => {
    const ph = params.add(scalarData[c]);
    return spec.jsonColumns?.includes(c) ? `${ph}::jsonb` : ph;
  });

  const sql = `INSERT INTO ${qIdent(spec.table)} (${colList}) VALUES (${valList.join(", ")}) RETURNING *`;
  const res = await runner.query(sql, params.values);
  const inserted = hydrateScalars(spec, res.rows[0] as Record<string, unknown>);

  for (const nested of nestedCreates) {
    const rel = spec.relations[nested.relName];
    if (!rel || rel.kind === "belongsTo" || nested.items.length === 0) continue;
    const localCol = rel.localField || "id";
    const parentId = inserted[localCol];
    for (const item of nested.items) {
      await runCreate(runner, rel.target, { data: { ...item, [rel.fk]: parentId } });
    }
  }

  const [hydrated] = await hydrateRelations(runner, spec, [inserted], args.select, args.include);
  return hydrated;
}

async function runUpdate(
  runner: Queryable,
  modelKey: ModelKey,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  args: Record<string, any>,
): Promise<Record<string, unknown>> {
  const spec = MODELS[modelKey];
  const rawData = (args.data ?? {}) as Record<string, unknown>;
  const alias = nextAlias("u");
  const params = new ParamBag();
  const sets: string[] = [];
  const nestedCreates: Array<{ relName: string; items: Record<string, unknown>[] }> = [];

  for (const [key, val] of Object.entries(rawData)) {
    if (val === undefined) continue;
    if (spec.relations[key]) {
      if (isPlainObject(val) && Array.isArray(val.create)) {
        nestedCreates.push({ relName: key, items: val.create as Record<string, unknown>[] });
      }
      continue;
    }
    if (!spec.columns.includes(key)) continue;
    if (isPlainObject(val) && ("increment" in val || "decrement" in val)) {
      if (typeof val.increment === "number") {
        sets.push(`${qIdent(key)} = ${qIdent(key)} + ${params.add(val.increment)}`);
      } else if (typeof val.decrement === "number") {
        sets.push(`${qIdent(key)} = ${qIdent(key)} - ${params.add(val.decrement)}`);
      }
    } else {
      const normalized = normalizeWriteValue(spec, key, val);
      const ph = params.add(normalized);
      sets.push(`${qIdent(key)} = ${spec.jsonColumns?.includes(key) ? `${ph}::jsonb` : ph}`);
    }
  }

  if (spec.hasUpdatedAt && rawData.updatedAt === undefined) {
    sets.push(`${qIdent("updatedAt")} = ${params.add(new Date())}`);
  }

  if (sets.length === 0) {
    const existing = await runFindMany(runner, modelKey, {
      where: args.where,
      take: 1,
      select: args.select,
      include: args.include,
    });
    if (!existing[0]) throw new Error(`Record not found in "${spec.table}".`);
    return existing[0];
  }

  const whereSql = buildWhere(spec, args.where, alias, params);
  const sql = `UPDATE ${qIdent(spec.table)} AS ${qIdent(alias)} SET ${sets.join(", ")} WHERE ${whereSql} RETURNING *`;
  const res = await runner.query(sql, params.values);
  if (res.rows.length === 0) {
    throw new Error(`Record not found in "${spec.table}".`);
  }
  const updated = hydrateScalars(spec, res.rows[0] as Record<string, unknown>);

  for (const nested of nestedCreates) {
    const rel = spec.relations[nested.relName];
    if (!rel || rel.kind === "belongsTo" || nested.items.length === 0) continue;
    const localCol = rel.localField || "id";
    const parentId = updated[localCol];
    for (const item of nested.items) {
      await runCreate(runner, rel.target, { data: { ...item, [rel.fk]: parentId } });
    }
  }

  const [hydrated] = await hydrateRelations(runner, spec, [updated], args.select, args.include);
  return hydrated;
}

async function runUpsert(
  runner: Queryable,
  modelKey: ModelKey,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  args: Record<string, any>,
): Promise<Record<string, unknown>> {
  const spec = MODELS[modelKey];
  const expandedWhere = expandWhere(spec, args.where ?? {});
  const conflictCols = Object.keys(expandedWhere).filter((c) => spec.columns.includes(c));
  const rawCreate = { ...expandedWhere, ...(args.create ?? {}) } as Record<string, unknown>;
  const rawUpdate = (args.update ?? {}) as Record<string, unknown>;
  const now = new Date();

  const insertData: Record<string, unknown> = { ...(spec.defaults ?? {}) };
  if (spec.autoId && !rawCreate.id) insertData.id = crypto.randomUUID();
  if (spec.hasCreatedAt && !rawCreate.createdAt) insertData.createdAt = now;
  if (spec.hasUpdatedAt && !rawCreate.updatedAt) insertData.updatedAt = now;

  for (const [key, val] of Object.entries(rawCreate)) {
    if (val === undefined || !spec.columns.includes(key)) continue;
    insertData[key] = normalizeWriteValue(spec, key, val);
  }

  const insertCols = Object.keys(insertData);
  const params = new ParamBag();
  const colList = insertCols.map(qIdent).join(", ");
  const valList = insertCols.map((c) => {
    const ph = params.add(insertData[c]);
    return spec.jsonColumns?.includes(c) ? `${ph}::jsonb` : ph;
  });

  const updateSets: string[] = [];
  for (const [key, val] of Object.entries(rawUpdate)) {
    if (val === undefined || !spec.columns.includes(key)) continue;
    if (isPlainObject(val) && ("increment" in val || "decrement" in val)) {
      if (typeof val.increment === "number") {
        updateSets.push(`${qIdent(key)} = ${qIdent(spec.table)}.${qIdent(key)} + ${params.add(val.increment)}`);
      } else if (typeof val.decrement === "number") {
        updateSets.push(`${qIdent(key)} = ${qIdent(spec.table)}.${qIdent(key)} - ${params.add(val.decrement)}`);
      }
    } else {
      const normalized = normalizeWriteValue(spec, key, val);
      const ph = params.add(normalized);
      updateSets.push(`${qIdent(key)} = ${spec.jsonColumns?.includes(key) ? `${ph}::jsonb` : ph}`);
    }
  }
  if (spec.hasUpdatedAt && updateSets.length > 0 && rawUpdate.updatedAt === undefined) {
    updateSets.push(`${qIdent("updatedAt")} = ${params.add(now)}`);
  }

  const conflictList = conflictCols.map(qIdent).join(", ");
  let row: Record<string, unknown>;

  if (updateSets.length > 0) {
    const sql = `INSERT INTO ${qIdent(spec.table)} (${colList}) VALUES (${valList.join(", ")}) ON CONFLICT (${conflictList}) DO UPDATE SET ${updateSets.join(", ")} RETURNING *`;
    const res = await runner.query(sql, params.values);
    row = hydrateScalars(spec, res.rows[0] as Record<string, unknown>);
  } else {
    const sql = `INSERT INTO ${qIdent(spec.table)} (${colList}) VALUES (${valList.join(", ")}) ON CONFLICT (${conflictList}) DO NOTHING RETURNING *`;
    const res = await runner.query(sql, params.values);
    if (res.rows.length > 0) {
      row = hydrateScalars(spec, res.rows[0] as Record<string, unknown>);
    } else {
      const existing = await runFindMany(runner, modelKey, { where: args.where, take: 1 });
      if (!existing[0]) throw new Error(`Upsert failed to load existing row in "${spec.table}".`);
      row = existing[0];
    }
  }

  const [hydrated] = await hydrateRelations(runner, spec, [row], args.select, args.include);
  return hydrated;
}

function createDelegate(runner: Queryable, modelKey: ModelKey): ModelDelegate {
  const spec = MODELS[modelKey];

  return {
    findMany: (args) => runFindMany(runner, modelKey, args),

    findFirst: async (args = {}) => {
      const rows = await runFindMany(runner, modelKey, { ...args, take: 1 });
      return rows[0] ?? null;
    },

    findUnique: async (args) => {
      const rows = await runFindMany(runner, modelKey, { ...args, take: 1 });
      return rows[0] ?? null;
    },

    findUniqueOrThrow: async (args) => {
      const rows = await runFindMany(runner, modelKey, { ...args, take: 1 });
      if (!rows[0]) throw new Error(`Record not found in "${spec.table}".`);
      return rows[0];
    },

    create: (args) => runCreate(runner, modelKey, args),

    createMany: async (args) => {
      const rawItems = (Array.isArray(args.data) ? args.data : [args.data]) as Record<string, unknown>[];
      if (rawItems.length === 0) return { count: 0 };
      const now = new Date();
      let count = 0;

      for (const rawItem of rawItems) {
        const scalarData: Record<string, unknown> = { ...(spec.defaults ?? {}) };
        if (spec.autoId && !rawItem.id) scalarData.id = crypto.randomUUID();
        if (spec.hasCreatedAt && !rawItem.createdAt) scalarData.createdAt = now;
        if (spec.hasUpdatedAt && !rawItem.updatedAt) scalarData.updatedAt = now;
        for (const [key, val] of Object.entries(rawItem)) {
          if (val === undefined || !spec.columns.includes(key)) continue;
          scalarData[key] = normalizeWriteValue(spec, key, val);
        }
        const cols = Object.keys(scalarData);
        const params = new ParamBag();
        const colList = cols.map(qIdent).join(", ");
        const valList = cols.map((c) => {
          const ph = params.add(scalarData[c]);
          return spec.jsonColumns?.includes(c) ? `${ph}::jsonb` : ph;
        });
        const conflict = args.skipDuplicates ? " ON CONFLICT DO NOTHING" : "";
        const res = await runner.query(
          `INSERT INTO ${qIdent(spec.table)} (${colList}) VALUES (${valList.join(", ")})${conflict}`,
          params.values,
        );
        count += res.rowCount ?? 0;
      }

      return { count };
    },

    update: (args) => runUpdate(runner, modelKey, args),

    updateMany: async (args) => {
      const rawData = (args.data ?? {}) as Record<string, unknown>;
      const alias = nextAlias("u");
      const params = new ParamBag();
      const sets: string[] = [];

      for (const [key, val] of Object.entries(rawData)) {
        if (val === undefined || !spec.columns.includes(key)) continue;
        const normalized = normalizeWriteValue(spec, key, val);
        const ph = params.add(normalized);
        sets.push(`${qIdent(key)} = ${spec.jsonColumns?.includes(key) ? `${ph}::jsonb` : ph}`);
      }
      if (spec.hasUpdatedAt && rawData.updatedAt === undefined) {
        sets.push(`${qIdent("updatedAt")} = ${params.add(new Date())}`);
      }
      if (sets.length === 0) return { count: 0 };

      const whereSql = buildWhere(spec, args.where, alias, params);
      const sql = `UPDATE ${qIdent(spec.table)} AS ${qIdent(alias)} SET ${sets.join(", ")} WHERE ${whereSql}`;
      const res = await runner.query(sql, params.values);
      return { count: res.rowCount ?? 0 };
    },

    upsert: (args) => runUpsert(runner, modelKey, args),

    delete: async (args) => {
      const alias = nextAlias("d");
      const params = new ParamBag();
      const whereSql = buildWhere(spec, args.where, alias, params);
      const sql = `DELETE FROM ${qIdent(spec.table)} AS ${qIdent(alias)} WHERE ${whereSql} RETURNING *`;
      const res = await runner.query(sql, params.values);
      if (res.rows.length === 0) throw new Error(`Record not found in "${spec.table}".`);
      return hydrateScalars(spec, res.rows[0] as Record<string, unknown>);
    },

    deleteMany: async (args = {}) => {
      const alias = nextAlias("d");
      const params = new ParamBag();
      const whereSql = buildWhere(spec, args.where, alias, params);
      const sql = `DELETE FROM ${qIdent(spec.table)} AS ${qIdent(alias)} WHERE ${whereSql}`;
      const res = await runner.query(sql, params.values);
      return { count: res.rowCount ?? 0 };
    },

    count: async (args = {}) => {
      const alias = nextAlias("c");
      const params = new ParamBag();
      const whereSql = buildWhere(spec, args.where, alias, params);
      const sql = `SELECT COUNT(*)::int AS "_count" FROM ${qIdent(spec.table)} AS ${qIdent(alias)} WHERE ${whereSql}`;
      const res = await runner.query(sql, params.values);
      return Number((res.rows[0] as { _count?: number } | undefined)?._count ?? 0);
    },

    groupBy: async (args) => {
      const byCols = (Array.isArray(args.by) ? args.by : [args.by]) as string[];
      for (const col of byCols) {
        if (!spec.columns.includes(col)) {
          throw new Error(`Invalid groupBy column "${col}" on "${spec.table}".`);
        }
      }
      const alias = nextAlias("g");
      const params = new ParamBag();
      const whereSql = buildWhere(spec, args.where, alias, params);
      const groupList = byCols.map((c) => `${qIdent(alias)}.${qIdent(c)}`).join(", ");
      const sql = `SELECT ${groupList}, COUNT(*)::int AS "_all_count" FROM ${qIdent(spec.table)} AS ${qIdent(alias)} WHERE ${whereSql} GROUP BY ${groupList}`;
      const res = await runner.query(sql, params.values);
      return (res.rows as Record<string, unknown>[]).map((row) => {
        const item: Record<string, unknown> & { _count: { _all: number } } = {
          _count: { _all: Number(row._all_count ?? 0) },
        };
        for (const col of byCols) item[col] = row[col];
        return item;
      });
    },
  };
}

function buildClientFromRunner(runner: Queryable, pool: Pool): DbClient {
  const client: Record<string, unknown> = {};
  for (const key of Object.keys(MODELS) as ModelKey[]) {
    client[key] = createDelegate(runner, key);
  }

  client.$queryRaw = async <T = unknown>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T> => {
    const params = new ParamBag();
    let sql = "";
    strings.forEach((chunk, index) => {
      sql += chunk;
      if (index < values.length) {
        sql += params.add(values[index]);
      }
    });
    const res: QueryResult = await runner.query(sql, params.values);
    return res.rows as unknown as T;
  };

  client.$transaction = async <T>(fn: (tx: DbClient) => Promise<T>): Promise<T> => {
    const pgClient = await pool.connect();
    try {
      await pgClient.query("BEGIN");
      const txClient = buildClientFromRunner(pgClient, pool);
      const result = await fn(txClient);
      await pgClient.query("COMMIT");
      return result;
    } catch (error) {
      await pgClient.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      pgClient.release();
    }
  };

  client.$disconnect = async () => {
    await pool.end();
  };

  return client as unknown as DbClient;
}

export function createPgDbClient(pool: Pool): DbClient {
  return buildClientFromRunner(pool, pool);
}
