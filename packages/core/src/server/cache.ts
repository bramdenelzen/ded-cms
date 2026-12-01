import { unstable_cache } from "next/cache";
import type { CollectionQueryValue, Entry } from "../shared/fields";
import * as cols from "./collections";
import { openData } from "./encryption";
import { liveEntries, liveEntryData } from "./images";
import * as media from "./media";
import * as pages from "./pages";
import { flushCount, routeTags, tags } from "./tags";

/**
 * Cached reads for the live site. Only published data goes through here: drafts, the editor
 * preview and the admin call `collections.ts` / `pages.ts` directly and are never cached.
 *
 * Each read is its own cache entry with the tags of what it depends on (see `tags.ts`). The reads
 * are never nested inside each other: Next.js bypasses an `unstable_cache` called inside another
 * one, which would fold a component's data into its page and lose the per-component entries.
 *
 * Results pass through JSON, so they must be plain data (no Dates, no class instances).
 *
 * Entries are cached with encrypted fields still encrypted (`sealed`) and decrypted after the
 * read, because Next.js may keep the cache on disk: plain text there would undo the encryption.
 */

/** Data reads used to resolve component props. The live site passes `liveReader`, drafts `directReader`. */
export interface Reader {
  queryEntries(q: CollectionQueryValue): Promise<Entry[]>;
  findEntryById(collection: string, id: string): Promise<Entry | null>;
  getCollection(slug: string): Promise<cols.Collection | null>;
  /** A media item, or null when it was deleted. Images read it to show the current file and alt text. */
  getMedia(id: string): Promise<media.MediaRecord | null>;
}

const options = {
  /** Changes when the code collection definitions change, so a deploy never reads an old cached schema. */
  generation: "0",
};

export function setCacheOptions(o: Partial<typeof options>) {
  Object.assign(options, o);
}

/** Test seam: runs between a cached read's database query and storing its result. */
export const testHooks: { afterRead?: (name: string) => Promise<void> } = {};

/** Thrown inside a cached read whose data may predate a write that landed meanwhile, so it isn't stored. */
class StaleRead extends Error {}

async function cached<T>(name: string, keyParts: unknown[], tagList: string[], fn: () => Promise<T>): Promise<T> {
  const read = async () => {
    const before = flushCount();
    const value = await fn();
    await testHooks.afterRead?.(name);
    // A publish between our query and the store would be lost: the flush ran before the entry
    // existed, so the old data would stay cached. Don't store it; the caller gets a direct read.
    if (flushCount() !== before) throw new StaleRead();
    return value;
  };
  try {
    return await unstable_cache(read, ["ded-cms", options.generation, name, JSON.stringify(keyParts)], {
      tags: [tags.all(), ...tagList],
      // No time limit: data changes only when a write revalidates its tags.
      revalidate: false,
    })();
  } catch (e) {
    if (e instanceof StaleRead) return fn();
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

/**
 * Entries come out of the cache with their images read live (see `images.ts`). That happens after
 * the cached read, so a media edit clears only the media item, not every query that shows it.
 */
export async function queryEntries(q: CollectionQueryValue, opts: { includeCode?: boolean } = {}): Promise<Entry[]> {
  const slug = q?.collection ?? "";
  const sealed = await cached("query", [q, !!opts.includeCode], [tags.collection(slug), tags.schema(slug)], () =>
    cols.queryEntries(q, { includeCode: opts.includeCode, sealed: true }),
  );
  const entries = sealed.map((e) => ({ ...e, data: openData(slug, e.data) }));
  return entries.length ? liveEntries(entries, (await getCollection(slug, { includeCode: true }))?.fields, getMedia) : entries;
}

export async function findEntryById(collection: string, id: string): Promise<Entry | null> {
  const entry = await cached("entry", [collection, id], [tags.entry(id), tags.collection(collection), tags.schema(collection)], () =>
    cols.findEntryById(collection, id, { sealed: true }),
  );
  if (!entry) return null;
  return { ...entry, data: await liveEntryData(openData(collection, entry.data), (await getCollection(collection))?.fields, getMedia) };
}

/** A global's published data (code globals included). */
export async function getGlobal(slug: string): Promise<Record<string, unknown> | null> {
  const data = await cached("global", [slug], [tags.collection(slug), tags.schema(slug)], async () => {
    try {
      const { entry } = await cols.getGlobalEntry(slug, { includeCode: true, sealed: true });
      return entry.publishedData ?? null;
    } catch {
      return null;
    }
  });
  return data && liveEntryData(openData(slug, data), (await getCollection(slug, { includeCode: true }))?.fields, getMedia);
}

/** A media item, or null once it is deleted. Cleared when it is edited, replaced or deleted. */
export function getMedia(id: string): Promise<media.MediaRecord | null> {
  return cached("media", [id], [tags.media(id)], () => media.getMedia(id).catch(() => null));
}

export function listPublicPaths() {
  return cached("sitemap", [], [tags.sitemap()], () => cols.listPublicPaths());
}

export const liveReader: Reader = {
  queryEntries: (q) => queryEntries(q),
  findEntryById,
  getCollection: (slug) => getCollection(slug),
  getMedia,
};

/** Uncached reads for drafts and the editor preview. Images are read live here too. */
export const directReader = (draft: boolean): Reader => {
  const getMedia = (id: string) => media.getMedia(id).catch(() => null);
  const fieldsOf = async (slug: string) => (await cols.getCollection(slug, { includeCode: true }).catch(() => null))?.fields;
  return {
    queryEntries: async (q) => {
      const entries = await cols.queryEntries(q, { draft });
      return entries.length ? liveEntries(entries, await fieldsOf(q.collection), getMedia) : entries;
    },
    findEntryById: async (c, id) => {
      const entry = await cols.findEntryById(c, id, { draft });
      return entry && { ...entry, data: await liveEntryData(entry.data, await fieldsOf(c), getMedia) };
    },
    getCollection: (slug) => cols.getCollection(slug).catch(() => null),
    getMedia,
  };
};
