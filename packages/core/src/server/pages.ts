import { sql } from "./db";
import { HttpError } from "./auth";
import { LAYOUT_OUTLET, type Node, type PageContent } from "../shared/config";
import { newId } from "../shared/tree";
import { getCollection } from "./collections";
import { basePathOf, flush, pageChanged } from "./tags";
import { applyTreeOps, collectOps, type MigrationMap } from "../migrations";
import { contentVersion } from "./content-migrations";

export interface PageRecord {
  id: string;
  path: string | null;
  title: string;
  /** Set for template pages: the collection whose entries use this page as their layout. */
  templateFor: string | null;
  templateForSlug: string | null;
  /** The site layout: header, footer and everything around each page's content. There is at most one. */
  isLayout: boolean;
  draft: PageContent;
  published: PageContent | null;
  publishedAt: string | null;
  updatedAt: string;
  status: "draft" | "published" | "changed";
}

const EMPTY: PageContent = { nodes: [], seo: {} };

function rowToPage(r: any): PageRecord {
  const status =
    r.published == null ? "draft" : JSON.stringify(r.published) === JSON.stringify(r.draft) ? "published" : "changed";
  return {
    id: r.id,
    path: r.path,
    title: r.title,
    templateFor: r.template_for,
    templateForSlug: r.template_slug ?? null,
    isLayout: !!r.is_layout,
    draft: r.draft,
    published: r.published,
    publishedAt: r.published_at?.toISOString?.() ?? null,
    updatedAt: r.updated_at?.toISOString?.() ?? r.updated_at,
    status,
  };
}

export function normalizePath(p: unknown): string {
  if (typeof p !== "string") throw new HttpError(400, "Path is required");
  let path = p.trim().toLowerCase();
  if (!path.startsWith("/")) path = "/" + path;
  path = path.replace(/\/+$/, "") || "/";
  if (!/^\/([a-z0-9-]+(\/[a-z0-9-]+)*)?$/.test(path)) {
    throw new HttpError(400, "Path may only contain lowercase letters, numbers, dashes and slashes");
  }
  if (/^\/(admin|api|cms-preview|_next)(\/|$)/.test(path)) throw new HttpError(400, "This path is reserved");
  return path;
}

function stripVersion(c: PageContent): PageContent {
  return { nodes: c.nodes, seo: c.seo ?? {} };
}

function validateContent(c: unknown, opts: { layout?: boolean; keepVersion?: boolean } = {}): PageContent {
  const content = c as PageContent;
  if (!content || !Array.isArray(content.nodes)) throw new HttpError(400, "Invalid page content");
  const check = (nodes: Node[]) => {
    for (const n of nodes) {
      if (typeof n?.id !== "string" || typeof n?.type !== "string" || typeof n?.props !== "object") {
        throw new HttpError(400, "Invalid node in page content");
      }
      for (const children of Object.values(n.slots ?? {})) check(children);
    }
  };
  check(content.nodes);
  let outlets = 0;
  const countOutlets = (nodes: Node[], root: boolean) => {
    for (const n of nodes) {
      if (n.type === LAYOUT_OUTLET) {
        if (!root || !opts.layout) throw new HttpError(400, "The page content area can only be placed directly in the site layout");
        outlets++;
      }
      for (const children of Object.values(n.slots ?? {})) countOutlets(children, false);
    }
  };
  countOutlets(content.nodes, true);
  if (opts.layout && outlets !== 1) throw new HttpError(400, "The site layout needs exactly one page content area");
  const out: PageContent = { nodes: content.nodes, seo: content.seo ?? {} };
  if (opts.keepVersion && typeof content.v === "number") out.v = content.v;
  return out;
}

function base() {
  return sql()`select p.*, c.slug as template_slug from cms_pages p left join cms_collections c on c.id = p.template_for`;
}

export async function listPages(): Promise<PageRecord[]> {
  const rows = await sql()`${base()} order by p.template_for nulls first, p.path`;
  return rows.map(rowToPage);
}

export async function getPage(id: string): Promise<PageRecord> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "Page not found");
  const [row] = await sql()`${base()} where p.id = ${id}`;
  if (!row) throw new HttpError(404, "Page not found");
  const page = rowToPage(row);
  // The editor sends the version back with each save, so a save from before a deploy that ran
  // content migrations can be brought up to date (see `migrateStaleDraft`).
  page.draft = { ...page.draft, v: await contentVersion(sql()) };
  return page;
}

/**
 * A draft saved by an editor that was opened before content migrations ran still has the old
 * shape. Apply the migrations it missed, so the save doesn't put old props back. A draft without a
 * version (API clients, seed scripts) is taken as current.
 */
async function migrateStaleDraft(draft: PageContent, migrations: MigrationMap | undefined): Promise<PageContent> {
  const v = draft.v;
  if (typeof v !== "number") return draft;
  const current = await contentVersion(sql());
  if (v === current) return draft;
  const reload = "The site was updated while this page was open. Reload the page to keep editing; your last change was not saved.";
  const known = v === 0 ? [] : await sql()`select seq from cms_content_migrations where seq = ${v}`;
  if (v > current || (v !== 0 && !known.length)) throw new HttpError(409, reload);
  const missed = await sql()<{ id: string }[]>`select id from cms_content_migrations where seq > ${v} order by seq`;
  let content = draft;
  for (const { id } of missed) {
    const m = migrations?.[id];
    if (!m) throw new HttpError(409, reload);
    content = applyTreeOps(content, collectOps((b) => m.up(b))).content;
  }
  return content;
}

export async function createPage(input: { path: string; title: string; draft?: PageContent }): Promise<PageRecord> {
  const path = normalizePath(input.path);
  if (!input.title?.trim()) throw new HttpError(400, "Title is required");
  const draft = input.draft ? validateContent(input.draft) : EMPTY;
  try {
    const [row] = await sql()`
      insert into cms_pages (path, title, draft) values (${path}, ${input.title.trim()}, ${sql().json(draft as any)}) returning id`;
    return getPage(row.id);
  } catch (e: any) {
    if (e?.code === "23505") throw new HttpError(409, `A page already exists at ${path}`);
    throw e;
  }
}

/** Create the template page for a collection (its entries render with it at basePath/slug). */
export async function createTemplatePage(collectionSlug: string): Promise<PageRecord> {
  const c = await getCollection(collectionSlug);
  if (c.kind !== "collection") throw new HttpError(400, "Only collections can have a template page");
  if (c.templatePageId) return getPage(c.templatePageId);
  const [row] = await sql()`
    insert into cms_pages (title, template_for, draft) values (${c.name + " template"}, ${c.id}, ${sql().json(EMPTY as any)}) returning id`;
  return getPage(row.id);
}

/** Create the site layout, or return it if it exists. It starts with just the page content area. */
export async function createLayoutPage(): Promise<PageRecord> {
  const existing = await getLayoutPage();
  if (existing) return existing;
  const draft: PageContent = { nodes: [{ id: newId(), type: LAYOUT_OUTLET, props: {} }], seo: {} };
  try {
    const [row] = await sql()`
      insert into cms_pages (title, is_layout, draft) values ('Site layout', true, ${sql().json(draft as any)}) returning id`;
    return getPage(row.id);
  } catch (e: any) {
    // Two editors clicked at once: the unique index let only one through.
    if (e?.code === "23505") return (await getLayoutPage())!;
    throw e;
  }
}

export async function getLayoutPage(): Promise<PageRecord | null> {
  const [row] = await sql()`${base()} where p.is_layout`;
  return row ? rowToPage(row) : null;
}

export async function updatePage(
  id: string,
  patch: { path?: string; title?: string; draft?: PageContent },
  opts: { migrations?: MigrationMap } = {},
): Promise<PageRecord> {
  const page = await getPage(id);
  const path = patch.path !== undefined && page.path !== null ? normalizePath(patch.path) : page.path;
  const title = patch.title?.trim() || page.title;
  const draft = patch.draft
    ? validateContent(await migrateStaleDraft(validateContent(patch.draft, { layout: page.isLayout, keepVersion: true }), opts.migrations), {
        layout: page.isLayout,
      })
    : stripVersion(page.draft);
  try {
    await sql()`
      update cms_pages set path = ${path}, title = ${title}, draft = ${sql().json(draft as any)}, updated_at = now()
      where id = ${id}`;
  } catch (e: any) {
    if (e?.code === "23505") throw new HttpError(409, `A page already exists at ${path}`);
    throw e;
  }
  const updated = await getPage(id);
  // Draft saves change nothing live. The path is shared by draft and live, so a move does.
  if (path !== page.path && page.published) await flushPage(updated, page.path);
  return updated;
}

/** Clear every cached read that shows this page's live version. */
async function flushPage(page: PageRecord, oldPath?: string | null) {
  const collectionBasePath = page.templateForSlug ? (await getCollection(page.templateForSlug).catch(() => null))?.basePath : null;
  flush(pageChanged(page, { oldPath, collectionBasePath }));
}

export async function publishPage(id: string): Promise<PageRecord> {
  await getPage(id);
  await sql()`update cms_pages set published = draft, published_at = now(), updated_at = now() where id = ${id}`;
  const page = await getPage(id);
  await flushPage(page);
  return page;
}

export async function unpublishPage(id: string): Promise<PageRecord> {
  await getPage(id);
  await sql()`update cms_pages set published = null, published_at = null, updated_at = now() where id = ${id}`;
  const page = await getPage(id);
  await flushPage(page);
  return page;
}

export async function deletePage(id: string) {
  const page = await getPage(id);
  await sql()`delete from cms_pages where id = ${id}`;
  if (page.published) await flushPage(page);
}

/** Discard draft changes and go back to the published version. */
export async function revertPage(id: string): Promise<PageRecord> {
  const page = await getPage(id);
  if (!page.published) throw new HttpError(400, "This page has never been published");
  await sql()`update cms_pages set draft = published, updated_at = now() where id = ${id}`;
  return getPage(id);
}

/**
 * Find what to render for a public URL path:
 * a normal page at that path, or an entry of a collection whose basePath matches.
 */
export async function routePath(
  path: string,
  opts: { draft?: boolean } = {},
): Promise<
  | { kind: "page"; page: PageRecord; content: PageContent }
  | { kind: "entry"; page: PageRecord; content: PageContent; collectionSlug: string; entryId: string }
  | null
> {
  const [row] = await sql()`${base()} where p.path = ${path}`;
  if (row) {
    const page = rowToPage(row);
    const content = opts.draft ? page.draft : page.published;
    return content ? { kind: "page", page, content } : null;
  }
  // "/blog/hello" can be an entry of the collection at "/blog"; "/hello" one of the collection at "/".
  const basePath = basePathOf(path);
  if (!basePath) return null;
  const slug = path.slice(path.lastIndexOf("/") + 1);
  const [hit] = await sql()`
    select p.*, c.slug as template_slug, e.id as entry_id, e.published_data is not null as entry_published
    from cms_collections c
    join cms_pages p on p.template_for = c.id
    join cms_entries e on e.collection_id = c.id and e.slug = ${slug}
    where c.base_path = ${basePath} and c.source = 'admin'`;
  if (!hit) return null;
  if (!opts.draft && !hit.entry_published) return null;
  const page = rowToPage(hit);
  const content = opts.draft ? page.draft : page.published;
  if (!content) return null;
  return { kind: "entry", page, content, collectionSlug: hit.template_slug, entryId: hit.entry_id };
}
