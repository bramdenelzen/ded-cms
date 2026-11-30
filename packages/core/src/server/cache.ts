import { unstable_cache } from "next/cache";
import type { CollectionQueryValue, Entry } from "../shared/fields";
import * as cols from "./collections";
import * as pages from "./pages";
import { routeTags, tags } from "./tags";

/**
 * Cached reads for the live site. Only published data goes through here: drafts, the editor
 * preview and the admin call `collections.ts` / `pages.ts` directly and are never cached.
 *
 * Each read is its own cache entry with the tags of what it depends on (see `tags.ts`). The reads
 * are never nested inside each other: Next.js bypasses an `unstable_cache` called inside another
 * one, which would fold a component's data into its page and lose the per-component entries.
 *
 * Results pass through JSON, so they must be plain data (no Dates, no class instances).
 */

/** Data reads used to resolve component props. The live site passes `liveReader`, drafts `directReader`. */
export interface Reader {
  queryEntries(q: CollectionQueryValue): Promise<Entry[]>;
  findEntryById(collection: string, id: string): Promise<Entry | null>;
  getCollection(slug: string): Promise<cols.Collection | null>;
}

/** Changes when the code collection definitions change, so a deploy never reads an old cached schema. */
let generation = "0";
export function setCacheGeneration(value: string) {
  generation = value;
}

async function cached<T>(name: string, keyParts: unknown[], tagList: string[], fn: () => Promise<T>): Promise<T> {
  try {
    return await unstable_cache(fn, ["ded-cms", generation, name, JSON.stringify(keyParts)], {
      tags: [tags.all(), ...tagList],
    })();
  } catch (e) {
    // Outside a Next.js server (scripts, tests) there is no cache: read directly.
    if (/incrementalCache missing/i.test(String((e as Error)?.message))) return fn();
    throw e;
  }
}

export type Route = Awaited<ReturnType<typeof pages.routePath>>;

/** What lives at a URL: a published page, an entry page (with its template), or nothing. */
export function route(path: string): Promise<Route> {
  return cached("route", [path], routeTags(path), () => pages.routePath(path));
}

/** The published site layout tree, or null. */
export function layout() {
  return cached("layout", [], [tags.layout()], async () => (await pages.getLayoutPage())?.published ?? null);
}

export function getCollection(slug: string, opts: { includeCode?: boolean } = {}): Promise<cols.Collection | null> {
  return cached("collection", [slug, !!opts.includeCode], [tags.schema(slug)], () =>
    cols.getCollection(slug, opts).catch(() => null),
  );
}

export function queryEntries(q: CollectionQueryValue, opts: { includeCode?: boolean } = {}): Promise<Entry[]> {
  const slug = q?.collection ?? "";
  return cached("query", [q, !!opts.includeCode], [tags.collection(slug), tags.schema(slug)], () =>
    cols.queryEntries(q, { includeCode: opts.includeCode }),
  );
}

export function findEntryById(collection: string, id: string): Promise<Entry | null> {
  return cached("entry", [collection, id], [tags.entry(id), tags.collection(collection), tags.schema(collection)], () =>
    cols.findEntryById(collection, id),
  );
}

/** A global's published data (code globals included). */
export function getGlobal(slug: string): Promise<Record<string, unknown> | null> {
  return cached("global", [slug], [tags.collection(slug), tags.schema(slug)], async () => {
    try {
      const { entry } = await cols.getGlobalEntry(slug, { includeCode: true });
      return entry.publishedData ?? null;
    } catch {
      return null;
    }
  });
}

export function listPublicPaths() {
  return cached("sitemap", [], [tags.sitemap()], () => cols.listPublicPaths());
}

export const liveReader: Reader = {
  queryEntries: (q) => queryEntries(q),
  findEntryById,
  getCollection: (slug) => getCollection(slug),
};

export const directReader = (draft: boolean): Reader => ({
  queryEntries: (q) => cols.queryEntries(q, { draft }),
  findEntryById: (c, id) => cols.findEntryById(c, id, { draft }),
  getCollection: (slug) => cols.getCollection(slug).catch(() => null),
});
