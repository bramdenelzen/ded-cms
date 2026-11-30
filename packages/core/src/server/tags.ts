import { revalidateTag } from "next/cache";

/**
 * The cache graph. Every cached read on the live site is tagged with the nodes it depends on,
 * and every write flushes the nodes it changed. A component's data is its own cache entry, so a
 * change deep down (an entry in a list on a page inside the layout) only refetches the entries
 * that read it; the page and layout trees around it stay cached.
 *
 * | Tag                   | Cached reads that carry it                                         |
 * | --------------------- | ------------------------------------------------------------------ |
 * | `path:<path>`         | The route lookup for that URL (page tree, or entry template tree)  |
 * | `base:<basePath>`     | Route lookups under a collection base path (`/blog/<slug>`)        |
 * | `layout`              | The site layout tree                                               |
 * | `collection:<slug>`   | Collection queries, entry picks, globals, `cms.find`               |
 * | `entry:<id>`          | Entry picks and the entry of an entry page                         |
 * | `schema:<slug>`       | Collection schemas, and every read that embeds them (entry URLs, maps) |
 * | `sitemap`             | The sitemap's list of public paths                                 |
 * | `all`                 | Everything (one flush clears the whole site)                       |
 */
export const TAG_PREFIX = "ded-cms:";

export const tags = {
  all: () => `${TAG_PREFIX}all`,
  path: (path: string) => `${TAG_PREFIX}path:${path}`,
  base: (basePath: string) => `${TAG_PREFIX}base:${basePath}`,
  layout: () => `${TAG_PREFIX}layout`,
  collection: (slug: string) => `${TAG_PREFIX}collection:${slug}`,
  entry: (id: string) => `${TAG_PREFIX}entry:${id}`,
  schema: (slug: string) => `${TAG_PREFIX}schema:${slug}`,
  sitemap: () => `${TAG_PREFIX}sitemap`,
};

/** The base path an entry URL would sit under, e.g. "/blog" for "/blog/hello". Null for top-level paths. */
export function basePathOf(path: string): string | null {
  const i = path.lastIndexOf("/");
  return i > 0 ? path.slice(0, i) : null;
}

/** Tags of a route lookup: the URL itself, and the base path an entry could be served under. */
export function routeTags(path: string): string[] {
  const b = basePathOf(path);
  return [tags.all(), tags.path(path), ...(b ? [tags.base(b)] : [])];
}

type Revalidate = (tag: string, profile?: unknown) => void;

/**
 * Expire tags right away. `{ expire: 0 }` makes the next request a cache miss instead of serving the
 * old content once more (stale-while-revalidate), so marketers see a publish on their next reload.
 * Next 15's `revalidateTag` takes one argument and ignores the second; Next 16 deprecates the
 * one-argument form.
 *
 * Writes outside a Next.js request (seed scripts, tests, code collection sync at startup) have no
 * cache to clear, so that case is ignored.
 */
export function flush(list: Iterable<string | null | undefined | false>) {
  const unique = new Set<string>();
  for (const t of list) if (t) unique.add(t);
  for (const tag of unique) {
    try {
      (revalidateTag as unknown as Revalidate)(tag, { expire: 0 });
    } catch (e) {
      if (/static generation store missing|incrementalCache missing/i.test(String((e as Error)?.message))) return;
      console.warn(`ded-cms: could not clear cache tag "${tag}": ${(e as Error)?.message ?? e}`);
    }
  }
}

/* ---------- What each write changes ---------- */

interface PageLike {
  path: string | null;
  isLayout: boolean;
  templateForSlug: string | null;
}

/**
 * A page's live version changed (publish, unpublish, delete) or its URL moved.
 * `collectionBasePath` is the base path of the collection a template page belongs to.
 */
export function pageChanged(page: PageLike, opts: { oldPath?: string | null; collectionBasePath?: string | null } = {}) {
  const out: string[] = [];
  if (page.isLayout) out.push(tags.layout());
  for (const p of [page.path, opts.oldPath]) if (p) out.push(tags.path(p), tags.sitemap());
  if (page.templateForSlug) {
    // Entry pages render with the template, and entry URLs only exist while it is published.
    out.push(tags.schema(page.templateForSlug), tags.collection(page.templateForSlug), tags.sitemap());
    if (opts.collectionBasePath) out.push(tags.base(opts.collectionBasePath));
  }
  return out;
}

interface CollectionLike {
  slug: string;
  basePath: string | null;
}

/** An entry's live data, slug or existence changed. */
export function entryChanged(c: CollectionLike, entryId: string) {
  return [
    tags.entry(entryId),
    tags.collection(c.slug),
    // The entry's own page (basePath/slug) appears or disappears, and the sitemap lists it.
    ...(c.basePath ? [tags.base(c.basePath), tags.sitemap()] : []),
  ];
}

/** A collection's schema, title field or base path changed, or the collection is gone. */
export function collectionChanged(c: CollectionLike, oldBasePath?: string | null) {
  return [
    tags.schema(c.slug),
    tags.collection(c.slug),
    ...[c.basePath, oldBasePath].flatMap((b) => (b ? [tags.base(b), tags.sitemap()] : [])),
  ];
}
