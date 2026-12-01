import { sql } from "./db";
import { HttpError } from "./auth";
import type { CollectionField } from "../shared/fields";
import { encryptedKeys, openData } from "./encryption";
import { entryChanged, flush } from "./tags";

/**
 * Inboxes: code collections with `admin: "inbox"`. Marketers can read entries, mark them
 * read or unread, and delete them. They can't create or edit entries or change the schema:
 * the site writes the data (cms.createEntry) and developers own the fields.
 */

export interface Inbox {
  slug: string;
  name: string;
  fields: CollectionField[];
  total: number;
  unread: number;
}

export interface InboxEntry {
  id: string;
  data: Record<string, unknown>;
  createdAt: string;
  readAt: string | null;
}

const iso = (v: any) => (v?.toISOString?.() ?? v ?? null) as string | null;

export async function listInboxes(): Promise<Inbox[]> {
  const rows = await sql()`
    select c.slug, c.name, c.fields,
      (select count(*)::int from cms_entries e where e.collection_id = c.id) as total,
      (select count(*)::int from cms_entries e where e.collection_id = c.id and e.read_at is null) as unread
    from cms_collections c
    where c.source = 'code' and c.admin_view = 'inbox'
    order by c.name`;
  return rows.map((r: any) => ({ slug: r.slug, name: r.name, fields: r.fields, total: r.total, unread: r.unread }));
}

async function inboxCollection(slug: string): Promise<{ id: string; fields: CollectionField[] }> {
  const [c] = await sql()`select id, fields from cms_collections where slug = ${slug} and source = 'code' and admin_view = 'inbox'`;
  if (!c) throw new HttpError(404, "Inbox not found");
  return { id: c.id, fields: c.fields };
}

async function inboxId(slug: string): Promise<string> {
  return (await inboxCollection(slug)).id;
}

export async function listInboxEntries(slug: string, opts: { q?: string; limit?: number; offset?: number } = {}) {
  const { id, fields } = await inboxCollection(slug);
  const db = sql();
  // Encrypted fields hold ciphertext, so they are left out of the search.
  const where = opts.q ? db`and (e.data - ${encryptedKeys(fields)}::text[])::text ilike ${"%" + opts.q + "%"}` : db``;
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500);
  const rows = await db`
    select e.id, e.data, e.created_at, e.read_at from cms_entries e
    where e.collection_id = ${id} ${where}
    order by e.created_at desc limit ${limit} offset ${opts.offset ?? 0}`;
  const [t] = await db<{ n: number }[]>`select count(*)::int as n from cms_entries e where e.collection_id = ${id} ${where}`;
  return {
    entries: rows.map((r: any): InboxEntry => ({ id: r.id, data: openData(slug, r.data), createdAt: iso(r.created_at)!, readAt: iso(r.read_at) })),
    total: t.n,
  };
}

async function inboxEntry(slug: string, entryId: string) {
  const id = await inboxId(slug);
  if (!/^[0-9a-f-]{36}$/i.test(entryId)) throw new HttpError(404, "Message not found");
  const [row] = await sql()`select id from cms_entries where id = ${entryId} and collection_id = ${id}`;
  if (!row) throw new HttpError(404, "Message not found");
}

export async function setRead(slug: string, entryId: string, read: boolean): Promise<{ ok: true }> {
  await inboxEntry(slug, entryId);
  await sql()`update cms_entries set read_at = ${read ? sql()`now()` : null} where id = ${entryId}`;
  return { ok: true };
}

export async function deleteInboxEntry(slug: string, entryId: string): Promise<{ ok: true }> {
  await inboxEntry(slug, entryId);
  await sql()`delete from cms_entries where id = ${entryId}`;
  // Server code may list inbox entries with cms.find.
  flush(entryChanged({ slug, basePath: null }, entryId));
  return { ok: true };
}
