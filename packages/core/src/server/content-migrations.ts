/**
 * Runs content migrations: developer files in the app's `migrations/` folder that rewrite stored
 * page trees and code collection entries when a component or field changes shape.
 *
 * Used by `ded-cms migrate` (the build) and by `next dev`. Imports nothing from Next.js, so it
 * runs in plain Node. Every function takes a transaction that already holds `MIGRATION_LOCK`.
 */
import type postgres from "postgres";
import { applyTreeOps, collectOps, isEntryOp, isTreeOp, type Migration, type MigrationOp } from "../migrations";
import type { PageContent } from "../shared/config";
import { decryptValue, encryptValue, isEncrypted, openData } from "./encryption";

type Tx = postgres.TransactionSql<{}>;
type Db = postgres.Sql<{}> | Tx;

export interface LoadedMigration {
  id: string;
  migration: Migration;
  /** sha256 of the file. Set by the CLI; a changed file that already ran fails the run. */
  hash?: string | null;
}

export interface AppliedMigration {
  seq: number;
  id: string;
  description: string;
  hash: string | null;
  pages: number;
  entries: number;
  appliedAt: string;
}

export interface MigrationRun {
  id: string;
  description: string;
  /** Page rows (pages, templates, the layout) whose draft or published tree changed. */
  pages: number;
  /** Entry rows whose data or published data changed. */
  entries: number;
}

export class MigrationError extends Error {}

/** Ids must sort in the order they were written: `YYYYMMDD-HHMMSS-name`. */
export const MIGRATION_ID = /^\d{8}-\d{6}-[a-z0-9][a-z0-9-]*$/;

export async function appliedMigrations(db: Db): Promise<AppliedMigration[]> {
  const rows = await db`select * from cms_content_migrations order by seq`;
  return rows.map((r) => ({
    seq: r.seq,
    id: r.id,
    description: r.description,
    hash: r.hash,
    pages: r.pages,
    entries: r.entries,
    appliedAt: new Date(r.applied_at).toISOString(),
  }));
}

/** The content version: the sequence number of the last applied migration (0 before the first). */
export async function contentVersion(db: Db): Promise<number> {
  const [r] = await db<{ v: number }[]>`select coalesce(max(seq), 0)::int as v from cms_content_migrations`;
  return r.v;
}

/** Ids from `available` that have not run on this database, in order. */
export async function pendingIds(db: Db, available: readonly string[]): Promise<string[]> {
  const done = new Set((await appliedMigrations(db)).map((m) => m.id));
  return [...available].filter((id) => !done.has(id)).sort();
}

/**
 * Apply every pending migration, oldest first, inside `tx`. Throws (so the caller's transaction
 * rolls back) when a migration fails, when an applied migration's file changed, or on a bad id.
 */
export async function runPending(tx: Tx, list: readonly LoadedMigration[], log: (line: string) => void = () => {}): Promise<MigrationRun[]> {
  const seen = new Set<string>();
  for (const m of list) {
    if (!MIGRATION_ID.test(m.id)) throw new MigrationError(`Migration id "${m.id}" must look like 20261202-221530-rename-cta`);
    if (seen.has(m.id)) throw new MigrationError(`Migration "${m.id}" is listed twice`);
    seen.add(m.id);
  }
  const applied = await appliedMigrations(tx);
  const byId = new Map(applied.map((a) => [a.id, a]));
  for (const m of list) {
    const a = byId.get(m.id);
    if (a?.hash && m.hash && a.hash !== m.hash) {
      throw new MigrationError(
        `Migration "${m.id}" was changed after it ran on this database. Undo the change and add a new migration instead.`,
      );
    }
  }
  const pending = list.filter((m) => !byId.has(m.id)).sort((a, b) => (a.id < b.id ? -1 : 1));
  const runs: MigrationRun[] = [];
  for (const m of pending) {
    const description = m.migration.description ?? "";
    let ops: MigrationOp[];
    try {
      ops = collectOps((b) => m.migration.up(b));
    } catch (e) {
      throw new MigrationError(`Migration "${m.id}" failed: ${(e as Error).message}`);
    }
    const [{ seq }] = await tx<{ seq: number }[]>`
      insert into cms_content_migrations (id, description, hash) values (${m.id}, ${description}, ${m.hash ?? null}) returning seq`;
    let counts: { pages: number; entries: number };
    try {
      counts = await applyOps(tx, ops, seq);
    } catch (e) {
      throw new MigrationError(`Migration "${m.id}" failed: ${(e as Error).message}`);
    }
    await tx`update cms_content_migrations set pages = ${counts.pages}, entries = ${counts.entries} where seq = ${seq}`;
    runs.push({ id: m.id, description, ...counts });
    log(`  ✓ ${m.id}${description ? ` (${description})` : ""}: ${counts.pages} page(s), ${counts.entries} entry(ies) changed`);
  }
  return runs;
}

const TREE_COLS = ["draft", "published"] as const;
const ENTRY_COLS = ["data", "published_data"] as const;

/**
 * Apply migration steps to every stored tree and entry. With `seq`, the old value of each changed
 * column is kept for `migrate:revert`.
 */
export async function applyOps(tx: Tx, ops: readonly MigrationOp[], seq: number | null): Promise<{ pages: number; entries: number }> {
  let pages = 0;
  let entries = 0;

  if (ops.some(isTreeOp)) {
    const rows = await tx`select id, draft, published from cms_pages order by id for update`;
    for (const row of rows) {
      let changedRow = false;
      for (const col of TREE_COLS) {
        const before = row[col] as PageContent | null;
        if (!before) continue;
        const { content, changed } = applyTreeOps(before, ops);
        if (!changed) continue;
        await write(tx, "cms_pages", row.id, col, before, content, seq);
        changedRow = true;
      }
      if (changedRow) pages++;
    }
  }

  const entryOps = ops.filter(isEntryOp);
  const collections = [...new Set(entryOps.map((o) => o.collection))];
  for (const slug of collections) {
    const [c] = await tx`select id, source from cms_collections where slug = ${slug}`;
    if (!c) continue; // not synced yet on this database: there is nothing to migrate
    if (c.source !== "code") {
      throw new Error(`"${slug}" is a collection marketers manage in the admin; migrations only change collections defined in code`);
    }
    const mine = entryOps.filter((o) => o.collection === slug);
    const rows = await tx`select id, data, published_data from cms_entries where collection_id = ${c.id} order by id for update`;
    for (const row of rows) {
      let changedRow = false;
      for (const col of ENTRY_COLS) {
        const before = row[col] as Record<string, unknown> | null;
        if (!before) continue;
        let data = structuredClone(before);
        for (const op of mine) data = applyEntryOp(slug, data, op);
        if (JSON.stringify(data) === JSON.stringify(before)) continue;
        await write(tx, "cms_entries", row.id, col, before, data, seq);
        changedRow = true;
      }
      if (changedRow) entries++;
    }
  }
  return { pages, entries };
}

async function write(tx: Tx, table: "cms_pages" | "cms_entries", id: string, col: string, before: unknown, after: unknown, seq: number | null) {
  const [r] = await tx`
    update ${tx(table)} set ${tx(col)} = ${tx.json(after as any)}, updated_at = now() where id = ${id}
    returning md5(${tx(col)}::text) as h`;
  if (seq !== null) {
    await tx`
      insert into cms_content_migration_rows (migration_seq, tbl, row_id, col, before, after_md5)
      values (${seq}, ${table}, ${id}, ${col}, ${tx.json(before as any)}, ${r.h})`;
  }
}

function applyEntryOp(collection: string, data: Record<string, unknown>, op: Extract<MigrationOp, { collection: string }>) {
  switch (op.kind) {
    case "renameField": {
      if (!Object.hasOwn(data, op.from)) return data;
      let v = data[op.from];
      // The field key is part of an encrypted value's associated data, so it must be sealed again.
      if (isEncrypted(v)) v = encryptValue(decryptValue(v, collection, op.from), collection, op.to);
      const out = { ...data, [op.to]: v };
      delete out[op.from];
      return out;
    }
    case "removeField": {
      if (!Object.hasOwn(data, op.key)) return data;
      const out = { ...data };
      delete out[op.key];
      return out;
    }
    case "transformEntries": {
      const sealed = Object.keys(data).filter((k) => isEncrypted(data[k]));
      const next = op.fn(structuredClone(openData(collection, data)));
      if (!next || typeof next !== "object" || Array.isArray(next)) {
        throw new Error(`transformEntries for "${collection}" must return an object`);
      }
      for (const k of sealed) {
        const v = next[k];
        if (typeof v === "string" && v !== "") next[k] = encryptValue(v, collection, k);
      }
      return next;
    }
  }
}

function lastApplied(applied: AppliedMigration[], id: string): AppliedMigration {
  const last = applied.at(-1);
  if (!last) throw new MigrationError("No migration has run on this database");
  if (last.id !== id) {
    throw new MigrationError(`Only the last applied migration can be undone. That is "${last.id}", not "${id}".`);
  }
  return last;
}

/** Run a migration's `down` and forget it ran. Only the last applied migration. */
export async function runDown(tx: Tx, list: readonly LoadedMigration[], id: string): Promise<MigrationRun> {
  const last = lastApplied(await appliedMigrations(tx), id);
  const m = list.find((x) => x.id === id)?.migration;
  if (!m) throw new MigrationError(`Migration "${id}" is not in the migrations folder`);
  if (!m.down) throw new MigrationError(`Migration "${id}" has no down(). Use migrate:revert to restore the stored old content.`);
  const counts = await applyOps(tx, collectOps((b) => m.down!(b)), null);
  await tx`delete from cms_content_migrations where seq = ${last.seq}`;
  return { id, description: m.description ?? "", ...counts };
}

export interface RevertResult {
  id: string;
  restored: number;
  /** Rows edited after the migration ran: left as they are. */
  skipped: { table: string; id: string; column: string }[];
}

/**
 * Put back the old content of every row the last migration changed, unless it was edited since.
 * Only the last applied migration.
 */
export async function runRevert(tx: Tx, id: string): Promise<RevertResult> {
  const last = lastApplied(await appliedMigrations(tx), id);
  const rows = await tx`select * from cms_content_migration_rows where migration_seq = ${last.seq}`;
  let restored = 0;
  const skipped: RevertResult["skipped"] = [];
  for (const r of rows) {
    const [cur] = await tx`select md5(${tx(r.col)}::text) as h from ${tx(r.tbl)} where id = ${r.row_id} for update`;
    if (!cur || cur.h !== r.after_md5) {
      skipped.push({ table: r.tbl, id: r.row_id, column: r.col });
      continue;
    }
    await tx`update ${tx(r.tbl)} set ${tx(r.col)} = ${tx.json(r.before)}, updated_at = now() where id = ${r.row_id}`;
    restored++;
  }
  await tx`delete from cms_content_migrations where seq = ${last.seq}`;
  return { id, restored, skipped };
}
