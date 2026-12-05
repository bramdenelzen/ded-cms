import { sql } from "./db";
import { HttpError } from "./auth";
import { COLLECTION_FIELD_TYPES, type CollectionField, type Entry } from "../shared/fields";
import type { CodeCollectionDefinition, Node, PageContent } from "../shared/config";
import { entryPath, titleCase } from "../shared/fields";
import { walk } from "../shared/tree";
import { assertEncryptionKey, encryptedKeys, openData, sealData } from "./encryption";
import { collectionChanged, entryChanged, flush } from "./tags";

export interface Collection {
  id: string;
  slug: string;
  name: string;
  kind: "collection" | "global";
  source: "admin" | "code";
  fields: CollectionField[];
  titleField: string | null;
  basePath: string | null;
  templatePageId: string | null;
  /** True when the template page is published, so entries are live at basePath/slug. */
  templatePublished: boolean;
  entryCount: number;
}

export interface EntryRecord {
  id: string;
  collectionId: string;
  slug: string | null;
  data: Record<string, unknown>;
  publishedData: Record<string, unknown> | null;
  publishedAt: string | null;
  updatedAt: string;
  status: "draft" | "published" | "changed";
}

const SLUG_RE = /^[a-z][a-z0-9-]*$/;
const KEY_RE = /^[a-zA-Z][a-zA-Z0-9_]*$/;

function rowToCollection(r: any): Collection {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    kind: r.kind,
    source: r.source,
    fields: r.fields,
    titleField: r.title_field,
    basePath: r.base_path,
    templatePageId: r.template_page_id ?? null,
    templatePublished: !!r.template_published,
    entryCount: r.entry_count ?? 0,
  };
}

/**
 * `collection` is the collection's slug: encrypted values are bound to it and decrypted here.
 * `sealed` keeps them encrypted, for reads that are cached (see `cache.ts`): the cache then holds
 * ciphertext only, and the caller decrypts with `openData` after reading from it.
 */
function rowToEntry(r: any, collection: string, sealed = false): EntryRecord {
  const open = <T extends Record<string, unknown> | null>(d: T) => (sealed ? d : openData(collection, d));
  const status =
    r.published_data == null
      ? "draft"
      : JSON.stringify(r.published_data) === JSON.stringify(r.data)
        ? "published"
        : "changed";
  return {
    id: r.id,
    collectionId: r.collection_id,
    slug: r.slug,
    data: open(r.data),
    publishedData: open(r.published_data),
    publishedAt: r.published_at?.toISOString?.() ?? r.published_at ?? null,
    updatedAt: r.updated_at?.toISOString?.() ?? r.updated_at,
    status,
  };
}

/* ---------- Collections ---------- */

export async function listCollections(opts: { includeCode?: boolean } = {}): Promise<Collection[]> {
  const rows = await sql()`
    select c.*, p.id as template_page_id, p.published is not null as template_published,
      (select count(*)::int from cms_entries e where e.collection_id = c.id) as entry_count
    from cms_collections c
    left join cms_pages p on p.template_for = c.id
    where ${opts.includeCode ? sql()`true` : sql()`c.source = 'admin'`}
    order by c.kind, c.name`;
  return rows.map(rowToCollection);
}

export async function getCollection(slug: string, opts: { includeCode?: boolean } = {}): Promise<Collection> {
  const [row] = await sql()`
    select c.*, p.id as template_page_id, p.published is not null as template_published,
      (select count(*)::int from cms_entries e where e.collection_id = c.id) as entry_count
    from cms_collections c
    left join cms_pages p on p.template_for = c.id
    where c.slug = ${slug}`;
  if (!row || (row.source === "code" && !opts.includeCode)) throw new HttpError(404, `Collection "${slug}" not found`);
  return rowToCollection(row);
}

function normalizeBasePath(p: unknown): string | null {
  if (p == null || p === "") return null;
  // "/" puts entries at the top level (/studance); pages at the same path still win.
  if (typeof p !== "string" || (p !== "/" && !/^\/[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(p))) {
    throw new HttpError(400, "Base path must look like /blog, or be / for top-level URLs");
  }
  return p;
}

export async function createCollection(input: {
  slug: string;
  name: string;
  kind?: "collection" | "global";
  fields?: CollectionField[];
}): Promise<Collection> {
  if (!SLUG_RE.test(input.slug)) throw new HttpError(400, "Slug must be lowercase letters, numbers and dashes");
  if (!input.name?.trim()) throw new HttpError(400, "Name is required");
  const fields = (input.fields ?? [{ key: "title", label: "Title", type: "text", required: true }]).map((f) => validateField(f));
  try {
    await sql()`
      insert into cms_collections (slug, name, kind, fields, title_field)
      values (${input.slug}, ${input.name.trim()}, ${input.kind ?? "collection"}, ${sql().json(fields as any)},
              ${fields.find((f) => f.type === "text")?.key ?? null})`;
  } catch (e: any) {
    if (e?.code === "23505") throw new HttpError(409, `A collection with slug "${input.slug}" already exists`);
    throw e;
  }
  const created = await getCollection(input.slug);
  // Pages may already query this slug (and got nothing while it didn't exist).
  flush(collectionChanged(created));
  return created;
}

export async function updateCollection(
  slug: string,
  patch: { name?: string; titleField?: string | null; basePath?: string | null },
): Promise<Collection> {
  const c = await getCollection(slug);
  const name = patch.name?.trim() || c.name;
  const titleField = patch.titleField === undefined ? c.titleField : patch.titleField;
  if (titleField && !c.fields.some((f) => f.key === titleField)) throw new HttpError(400, "Unknown title field");
  const basePath = patch.basePath === undefined ? c.basePath : normalizeBasePath(patch.basePath);
  try {
    await sql()`
      update cms_collections set name = ${name}, title_field = ${titleField}, base_path = ${basePath}, updated_at = now()
      where id = ${c.id}`;
  } catch (e: any) {
    if (e?.code === "23505") throw new HttpError(409, "Another collection already uses this base path");
    throw e;
  }
  const updated = await getCollection(slug);
  flush(collectionChanged(updated, c.basePath));
  return updated;
}

export async function deleteCollection(slug: string) {
  const c = await getCollection(slug);
  if (c.entryCount > 0) {
    throw new HttpError(409, `"${c.name}" still has ${c.entryCount} entries. Delete them first.`);
  }
  const refs = await findPageReferences((props) => propsReferenceCollection(props, c.slug));
  if (refs.length) {
    throw new HttpError(409, `"${c.name}" is used on ${refs.length} page(s).`, { pages: refs });
  }
  await sql()`delete from cms_collections where id = ${c.id}`;
  flush(collectionChanged(c));
}

/* ---------- Fields ---------- */

/** `code`: the field comes from cms.config.ts, where `encrypted` is allowed. */
function validateField(f: CollectionField, opts: { code?: boolean } = {}): CollectionField {
  if (!f || typeof f !== "object") throw new HttpError(400, "Invalid field");
  if (!KEY_RE.test(f.key ?? "")) throw new HttpError(400, `Field key "${f.key}" must start with a letter and use only letters, numbers and _`);
  if (!COLLECTION_FIELD_TYPES.includes(f.type)) throw new HttpError(400, `Unknown field type "${f.type}"`);
  if (f.type === "select" && !(f.options?.length)) throw new HttpError(400, "Select fields need at least one option");
  return {
    key: f.key,
    label: f.label?.trim() || titleCase(f.key),
    type: f.type,
    required: !!f.required,
    description: f.description || undefined,
    options: f.type === "select" ? f.options : undefined,
    collection: f.type === "entry" ? f.collection : undefined,
    archived: f.archived || undefined,
    encrypted: (opts.code && f.encrypted) || undefined,
  };
}

async function saveFields(c: Collection, fields: CollectionField[]) {
  await sql()`update cms_collections set fields = ${sql().json(fields as any)}, updated_at = now() where id = ${c.id}`;
  // Field maps, title fields and bindings read the schema when a page renders.
  flush(collectionChanged(c));
}

export async function addField(slug: string, field: CollectionField): Promise<Collection> {
  const c = await getCollection(slug);
  const f = validateField(field);
  if (c.fields.some((x) => x.key === f.key)) throw new HttpError(409, `Field "${f.key}" already exists`);
  await saveFields(c, [...c.fields, f]);
  return getCollection(slug);
}

/**
 * Update a field. The key never changes (stored data is keyed by it).
 * Changing the type is only allowed while the field holds no data.
 */
export async function updateField(slug: string, key: string, patch: Partial<CollectionField>): Promise<Collection> {
  const c = await getCollection(slug);
  const i = c.fields.findIndex((x) => x.key === key);
  if (i < 0) throw new HttpError(404, `Field "${key}" not found`);
  const current = c.fields[i];
  const next = validateField({ ...current, ...patch, key });
  if (next.type !== current.type) {
    const usage = await fieldUsage(slug, key);
    if (usage.inUse) {
      throw new HttpError(409, `Cannot change the type of "${current.label}" because it holds data.`, usage);
    }
  }
  const fields = [...c.fields];
  fields[i] = next;
  await saveFields(c, fields);
  return getCollection(slug);
}

export async function reorderFields(slug: string, keys: string[]): Promise<Collection> {
  const c = await getCollection(slug);
  if (keys.length !== c.fields.length || !c.fields.every((f) => keys.includes(f.key))) {
    throw new HttpError(400, "Reorder must include every field exactly once");
  }
  await saveFields(c, keys.map((k) => c.fields.find((f) => f.key === k)!));
  return getCollection(slug);
}

export interface FieldUsage {
  inUse: boolean;
  /** Entries with a non-empty value in this field (draft or published). */
  entries: number;
  /** Pages that filter, sort or bind on this field. */
  pages: { id: string; title: string }[];
  /** True when the field is the collection's title field. */
  isTitleField: boolean;
}

/**
 * The "unused field" check: a field can only be deleted when no entry holds a value for it,
 * no page filters/sorts/binds on it, and it is not the title field.
 * Empty values are null, "", [] and false.
 */
export async function fieldUsage(slug: string, key: string): Promise<FieldUsage> {
  const c = await getCollection(slug);
  if (!c.fields.some((f) => f.key === key)) throw new HttpError(404, `Field "${key}" not found`);
  const [r] = await sql()<{ n: number }[]>`
    select count(*)::int as n from cms_entries
    where collection_id = ${c.id} and (
      (data ? ${key} and data -> ${key} not in ('null'::jsonb, '""'::jsonb, '[]'::jsonb, 'false'::jsonb))
      or (published_data ? ${key} and published_data -> ${key} not in ('null'::jsonb, '""'::jsonb, '[]'::jsonb, 'false'::jsonb))
    )`;
  const pages = await findPageReferences(
    (props, page) => propsReferenceField(props, c.slug, key) || (page.template_for === c.id && propsBindField(props, key)),
  );
  const isTitleField = c.titleField === key;
  return { inUse: r.n > 0 || pages.length > 0 || isTitleField, entries: r.n, pages, isTitleField };
}

export async function deleteField(slug: string, key: string): Promise<Collection> {
  const c = await getCollection(slug);
  const usage = await fieldUsage(slug, key);
  if (usage.inUse) {
    const reasons = [
      usage.entries ? `${usage.entries} entr${usage.entries === 1 ? "y has" : "ies have"} a value` : null,
      usage.pages.length ? `${usage.pages.length} page(s) use it` : null,
      usage.isTitleField ? "it is the title field" : null,
    ].filter(Boolean);
    throw new HttpError(409, `This field is still in use: ${reasons.join(", ")}. Archive it instead, or clear the data first.`, usage);
  }
  await saveFields(c, c.fields.filter((f) => f.key !== key));
  return getCollection(slug);
}

/* ---------- Page reference scanning ---------- */

type PageRow = { id: string; title: string; template_for: string | null; draft: PageContent; published: PageContent | null };

async function findPageReferences(test: (props: unknown, page: PageRow) => boolean): Promise<{ id: string; title: string }[]> {
  const pages = await sql()<PageRow[]>`select id, title, template_for, draft, published from cms_pages`;
  const hits: { id: string; title: string }[] = [];
  for (const page of pages) {
    let hit = false;
    for (const content of [page.draft, page.published]) {
      if (!content) continue;
      walk(content.nodes as Node[], (n) => {
        if (!hit && test(n.props, page)) hit = true;
      });
    }
    if (hit) hits.push({ id: page.id, title: page.title });
  }
  return hits;
}

/** Deep-scan prop values for objects matching a predicate. */
function deepSome(value: unknown, pred: (o: Record<string, unknown>) => boolean): boolean {
  if (Array.isArray(value)) return value.some((v) => deepSome(v, pred));
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    if (pred(o)) return true;
    return Object.values(o).some((v) => deepSome(v, pred));
  }
  return false;
}

function propsReferenceCollection(props: unknown, slug: string) {
  return deepSome(props, (o) => o.collection === slug && ("limit" in o || "filters" in o || "sort" in o || "id" in o));
}

function propsReferenceField(props: unknown, slug: string, key: string) {
  return deepSome(
    props,
    (o) =>
      o.collection === slug &&
      ((Array.isArray(o.filters) && o.filters.some((f: any) => f?.field === key)) ||
        (o.sort as any)?.field === key ||
        (!!o.map && typeof o.map === "object" && Object.values(o.map).includes(key))),
  );
}

/** Bound with "Use entry field", or written as a {key} token in template text. */
function propsBindField(props: unknown, key: string) {
  return deepSome(props, (o) => o.$bind === key) || JSON.stringify(props ?? null).includes(`{${key}}`);
}

/* ---------- Entries ---------- */

function validateEntryData(c: Collection, data: Record<string, unknown>, strict: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of c.fields) {
    const v = data[f.key];
    if (v === undefined) continue;
    out[f.key] = v;
  }
  if (strict) {
    const missing = c.fields.filter((f) => f.required && !f.archived && isEmpty(out[f.key]));
    if (missing.length) {
      throw new HttpError(400, `Required: ${missing.map((f) => f.label).join(", ")}`, {
        fields: missing.map((f) => f.key),
      });
    }
  }
  return out;
}

function isEmpty(v: unknown) {
  return v == null || v === "" || (Array.isArray(v) && v.length === 0);
}

function normalizeSlug(s: unknown): string | null {
  if (s == null || s === "") return null;
  const slug = String(s)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || null;
}

export async function listEntries(
  slug: string,
  opts: { q?: string; limit?: number; offset?: number; includeCode?: boolean } = {},
): Promise<{ collection: Collection; entries: EntryRecord[]; total: number }> {
  const c = await getCollection(slug, { includeCode: opts.includeCode });
  const db = sql();
  const q = opts.q?.trim();
  // Encrypted fields hold ciphertext, so they are left out of the search.
  const where = q
    ? db`and ((e.data - ${encryptedKeys(c.fields)}::text[])::text ilike ${"%" + q + "%"} or e.slug ilike ${"%" + q + "%"})`
    : db``;
  const rows = await db`
    select * from cms_entries e where e.collection_id = ${c.id} ${where}
    order by e.created_at desc limit ${opts.limit ?? 50} offset ${opts.offset ?? 0}`;
  const [t] = await db<{ n: number }[]>`select count(*)::int as n from cms_entries e where e.collection_id = ${c.id} ${where}`;
  return { collection: c, entries: rows.map((r) => rowToEntry(r, c.slug)), total: t.n };
}

export async function getEntry(id: string): Promise<{ collection: Collection; entry: EntryRecord }> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "Entry not found");
  const [row] = await sql()`select * from cms_entries where id = ${id}`;
  if (!row) throw new HttpError(404, "Entry not found");
  const [c] = await sql()`select slug, source from cms_collections where id = ${row.collection_id}`;
  if (c.source === "code") throw new HttpError(404, "Entry not found");
  return { collection: await getCollection(c.slug), entry: rowToEntry(row, c.slug) };
}

export async function createEntry(
  slug: string,
  input: { slug?: string | null; data: Record<string, unknown>; publish?: boolean },
  opts: { includeCode?: boolean } = {},
): Promise<EntryRecord> {
  const c = await getCollection(slug, opts);
  const plain = validateEntryData(c, input.data ?? {}, !!input.publish);
  const entrySlug = c.kind === "global" ? null : normalizeSlug(input.slug ?? (c.titleField ? plain[c.titleField] : null));
  const data = sealData(c.slug, c.fields, plain);
  try {
    const [row] = await sql()`
      insert into cms_entries (collection_id, slug, data, published_data, published_at)
      values (${c.id}, ${entrySlug}, ${sql().json(data as any)},
              ${input.publish ? sql().json(data as any) : null}, ${input.publish ? sql()`now()` : null})
      returning *`;
    if (input.publish) flush(entryChanged(c, row.id));
    return rowToEntry(row, c.slug);
  } catch (e: any) {
    if (e?.code === "23505") throw new HttpError(409, `Another entry already uses the slug "${entrySlug}"`);
    throw e;
  }
}

export async function updateEntry(id: string, input: { slug?: string | null; data?: Record<string, unknown> }): Promise<EntryRecord> {
  const { collection: c, entry } = await getEntry(id);
  const data = sealData(c.slug, c.fields, input.data ? validateEntryData(c, { ...entry.data, ...input.data }, false) : entry.data);
  const entrySlug = input.slug === undefined ? entry.slug : normalizeSlug(input.slug);
  try {
    const [row] = await sql()`
      update cms_entries set data = ${sql().json(data as any)}, slug = ${entrySlug}, updated_at = now()
      where id = ${id} returning *`;
    // A draft save changes nothing live, but the slug is shared by draft and live (it is the entry's URL).
    if (entrySlug !== entry.slug && entry.publishedData) flush(entryChanged(c, id));
    return rowToEntry(row, c.slug);
  } catch (e: any) {
    if (e?.code === "23505") throw new HttpError(409, `Another entry already uses the slug "${entrySlug}"`);
    throw e;
  }
}

export async function publishEntry(id: string): Promise<EntryRecord> {
  const { collection: c, entry } = await getEntry(id);
  validateEntryData(c, entry.data, true);
  const [row] = await sql()`
    update cms_entries set published_data = data, published_at = coalesce(published_at, now()), updated_at = now()
    where id = ${id} returning *`;
  flush(entryChanged(c, id));
  return rowToEntry(row, c.slug);
}

export async function unpublishEntry(id: string): Promise<EntryRecord> {
  const { collection: c } = await getEntry(id);
  const [row] = await sql()`
    update cms_entries set published_data = null, published_at = null, updated_at = now() where id = ${id} returning *`;
  flush(entryChanged(c, id));
  return rowToEntry(row, c.slug);
}

export async function deleteEntry(id: string) {
  const { collection: c } = await getEntry(id);
  await sql()`delete from cms_entries where id = ${id}`;
  flush(entryChanged(c, id));
}

/** Globals hold exactly one entry, created on first access. */
export async function getGlobalEntry(slug: string, opts: { includeCode?: boolean; sealed?: boolean } = {}): Promise<{ collection: Collection; entry: EntryRecord }> {
  const c = await getCollection(slug, opts);
  if (c.kind !== "global") throw new HttpError(400, `"${slug}" is not a global`);
  let [row] = await sql()`select * from cms_entries where collection_id = ${c.id} limit 1`;
  if (!row) {
    [row] = await sql()`insert into cms_entries (collection_id, data) values (${c.id}, '{}') returning *`;
  }
  return { collection: c, entry: rowToEntry(row, c.slug, opts.sealed) };
}

/* ---------- Public read API (used when rendering) ---------- */

/**
 * The public URL of an entry, or null when it has none. On the live site an entry only has a URL
 * once its collection's template page is published; drafts (editor canvas) get one as soon as a template exists.
 */
export function entryUrl(
  c: Pick<Collection, "basePath" | "templatePageId" | "templatePublished">,
  slug: string | null,
  draft = false,
): string | null {
  return c.basePath && c.templatePageId && (draft || c.templatePublished) && slug ? entryPath(c.basePath, slug) : null;
}

export function toPublicEntry(c: Collection, e: EntryRecord, draft: boolean): Entry | null {
  const data = draft ? e.data : e.publishedData;
  if (!data) return null;
  return { id: e.id, collection: c.slug, slug: e.slug, url: entryUrl(c, e.slug, draft), data, fields: {}, publishedAt: e.publishedAt };
}

export interface SitemapItem {
  path: string;
  lastModified: string;
}

/**
 * Every public URL: published pages, plus published entries of collections with a published template.
 * Pages and templates marked "hide from search engines" are left out.
 */
export async function listPublicPaths(): Promise<SitemapItem[]> {
  const pages = await sql()`
    select path, coalesce(published_at, updated_at) as modified from cms_pages
    where path is not null and published is not null
      and (published -> 'seo' ->> 'noIndex') is distinct from 'true'
    order by path`;
  const entries = await sql()`
    select c.base_path, e.slug, greatest(e.published_at, e.updated_at) as modified
    from cms_entries e
    join cms_collections c on c.id = e.collection_id
    join cms_pages p on p.template_for = c.id
    where c.source = 'admin' and c.base_path is not null and e.slug is not null
      and e.published_data is not null and p.published is not null
      and (p.published -> 'seo' ->> 'noIndex') is distinct from 'true'
    order by c.base_path, e.published_at desc nulls last`;
  const iso = (d: any) => (d?.toISOString?.() ?? String(d));
  const pagePaths = new Set(pages.map((r) => r.path as string));
  return [
    ...pages.map((r) => ({ path: r.path as string, lastModified: iso(r.modified) })),
    ...entries
      // A page at the same path wins over the entry when routing, so list it once.
      .map((r) => ({ path: entryPath(r.base_path as string, r.slug as string), lastModified: iso(r.modified) }))
      .filter((r) => !pagePaths.has(r.path)),
  ];
}

export async function queryEntries(
  q: { collection: string; filters?: { field: string; op: "eq" | "neq" | "contains"; value: string }[]; sort?: { field: string; dir: "asc" | "desc" }; limit?: number },
  opts: { draft?: boolean; includeCode?: boolean; sealed?: boolean } = {},
): Promise<Entry[]> {
  let c: Collection;
  try {
    c = await getCollection(q.collection, opts);
  } catch {
    return [];
  }
  const db = sql();
  const col = opts.draft ? db`data` : db`published_data`;
  // Encrypted fields hold ciphertext: they can't be filtered or sorted on.
  const valid = new Set(c.fields.filter((f) => !f.encrypted).map((f) => f.key));
  const conds = [opts.draft ? db`true` : db`published_data is not null`];
  for (const f of q.filters ?? []) {
    if (!valid.has(f.field)) continue;
    if (f.op === "eq") conds.push(db`${col} ->> ${f.field} = ${String(f.value)}`);
    else if (f.op === "neq") conds.push(db`coalesce(${col} ->> ${f.field}, '') <> ${String(f.value)}`);
    else if (f.op === "contains") conds.push(db`${col} ->> ${f.field} ilike ${"%" + f.value + "%"}`);
  }
  const where = conds.reduce((acc, cur) => db`${acc} and ${cur}`);
  const sortField = q.sort && (valid.has(q.sort.field) || q.sort.field === "publishedAt") ? q.sort : null;
  const order = !sortField
    ? db`published_at desc nulls last, created_at desc`
    : sortField.field === "publishedAt"
      ? sortField.dir === "asc"
        ? db`published_at asc`
        : db`published_at desc nulls last`
      : sortField.dir === "asc"
        ? db`${col} ->> ${sortField.field} asc`
        : db`${col} ->> ${sortField.field} desc`;
  const limit = Math.min(Math.max(q.limit ?? 10, 1), 100);
  const rows = await db`select * from cms_entries where collection_id = ${c.id} and ${where} order by ${order} limit ${limit}`;
  return rows.map((r) => toPublicEntry(c, rowToEntry(r, c.slug, opts.sealed), !!opts.draft)).filter((e): e is Entry => !!e);
}

export async function findEntryById(collectionSlug: string, id: string, opts: { draft?: boolean; sealed?: boolean } = {}): Promise<Entry | null> {
  let c: Collection;
  try {
    c = await getCollection(collectionSlug);
  } catch {
    return null;
  }
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await sql()`select * from cms_entries where id = ${id} and collection_id = ${c.id}`;
  return row ? toPublicEntry(c, rowToEntry(row, c.slug, opts.sealed), !!opts.draft) : null;
}

/* ---------- Code collections ---------- */

/** Make sure collections defined in code exist with the schema from code. */
export async function syncCodeCollections(defs: CodeCollectionDefinition[]) {
  for (const d of defs) {
    const fields: CollectionField[] = Object.entries(d.fields).map(([key, f]) =>
      validateField({ ...f, key, label: f.label ?? titleCase(key) } as CollectionField, { code: true }),
    );
    if (fields.some((f) => f.encrypted)) assertEncryptionKey(d.slug);
    const [existing] = await sql()`select id, source from cms_collections where slug = ${d.slug}`;
    if (existing && existing.source !== "code") {
      console.warn(`ded-cms: code collection "${d.slug}" clashes with a marketer collection; skipped`);
      continue;
    }
    await sql()`
      insert into cms_collections (slug, name, kind, source, fields, admin_view)
      values (${d.slug}, ${d.name}, ${d.kind ?? "collection"}, 'code', ${sql().json(fields as any)}, ${d.admin ?? "hidden"})
      on conflict (slug) do update set name = excluded.name, kind = excluded.kind, fields = excluded.fields,
        admin_view = excluded.admin_view, updated_at = now()`;
  }
}
