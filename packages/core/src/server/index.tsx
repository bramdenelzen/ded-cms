import "server-only";
import type { Metadata, MetadataRoute } from "next";
import type { CmsConfig, ComponentMeta } from "../shared/config";
import { toAdminMeta, toComponentMeta } from "../shared/config";
import type { CollectionQueryValue, Entry } from "../shared/fields";
import { interpolate } from "../shared/fields";
import { ensureMigrated } from "./db";
import { createHandler } from "./handler";
import * as cols from "./collections";
import * as pages from "./pages";
import { mergeResolved, resolveProps } from "./resolve";
import { RenderNodes } from "../render";

export { HttpError } from "./auth";
export type { Collection, EntryRecord, FieldUsage } from "./collections";
export type { PageRecord } from "./pages";

/**
 * Create the server side of the CMS for one Next.js app.
 *
 * ```ts
 * // src/cms.ts
 * import { createCms } from "@ded-cms/core/server";
 * import config from "../cms.config";
 * export const cms = createCms(config);
 * ```
 */
export function createCms(config: CmsConfig) {
  const components = new Map<string, ComponentMeta>(config.components.map((c) => [c.name, toComponentMeta(c)]));
  const g = globalThis as unknown as { __dedSynced?: Promise<void> };

  async function ready() {
    await ensureMigrated();
    g.__dedSynced ??= cols.syncCodeCollections(config.collections ?? []).catch((e) => {
      g.__dedSynced = undefined;
      throw e;
    });
    await g.__dedSynced;
  }

  function slugToPath(slug: string[] | undefined): string {
    return "/" + (slug ?? []).map((s) => decodeURIComponent(s).toLowerCase()).join("/");
  }

  async function load(slug: string[] | undefined) {
    await ready();
    const path = slugToPath(slug);
    if (!/^\/[a-z0-9\-/]*$/.test(path)) return null;
    const route = await pages.routePath(path);
    if (!route) return null;
    const entry = route.kind === "entry" ? await cols.findEntryById(route.collectionSlug, route.entryId) : null;
    const resolved = await resolveProps(route.content.nodes, components, { draft: false, entry });
    return { route, entry, nodes: mergeResolved(route.content.nodes, resolved) };
  }

  return {
    /** Route handlers for app/api/cms/[...path]/route.ts */
    handlers: createHandler(config, ready),

    /** Serializable config for the admin panel (no render functions). */
    adminMeta: () => toAdminMeta(config),

    /** Render the published page for a catch-all route. Returns null when nothing lives at that path. */
    async renderPage(slug: string[] | undefined) {
      const data = await load(slug);
      if (!data) return null;
      return <RenderNodes nodes={data.nodes} components={config.components} />;
    },

    /** Metadata for `generateMetadata` in the catch-all route. */
    async metadata(slug: string[] | undefined): Promise<Metadata> {
      const data = await load(slug);
      if (!data) return {};
      const seo = data.route.content.seo ?? {};
      const entry = data.entry;
      const collection = data.route.kind === "entry" ? await cols.getCollection(data.route.collectionSlug).catch(() => null) : null;
      // Template SEO texts may use {field} tokens, e.g. "Latest: {title}".
      const fill = (t: string | undefined) => (t && entry ? interpolate(t, entry, collection?.fields) : t);
      const title = fill(seo.title) || (entry ? entryTitle(entry.data, collection?.titleField) : "") || data.route.page.title;
      const description = fill(seo.description) || (entry ? text(entry.data.seoDescription ?? entry.data.excerpt ?? entry.data.description) : "");
      // A template's search image is shared by all entries, so prefer the entry's own image (e.g. its cover).
      const imageUrl = (entry && collection ? entryImage(entry.data, collection) : null) ?? seo.image?.url ?? null;
      const absolute = (url: string) => (config.siteUrl ? new URL(url, config.siteUrl).toString() : url);
      const path = slugToPath(slug);
      return {
        title,
        description: description || undefined,
        robots: seo.noIndex ? { index: false, follow: false } : undefined,
        alternates: config.siteUrl ? { canonical: absolute(path) } : undefined,
        openGraph: {
          title,
          description: description || undefined,
          url: config.siteUrl ? absolute(path) : undefined,
          images: imageUrl ? [{ url: absolute(imageUrl) }] : undefined,
          ...(entry ? { type: "article" as const, publishedTime: entry.publishedAt ?? undefined } : {}),
        },
      };
    },

    /**
     * Every public URL for `app/sitemap.ts`: published pages and published collection entries.
     * Pass `baseUrl` when `siteUrl` is not set in the config (sitemaps need absolute URLs).
     */
    async sitemap(opts: { baseUrl?: string } = {}): Promise<MetadataRoute.Sitemap> {
      await ready();
      const base = (opts.baseUrl ?? config.siteUrl ?? "").replace(/\/$/, "");
      const items = await cols.listPublicPaths();
      return items.map((i) => ({ url: base + (i.path === "/" ? "/" : i.path), lastModified: i.lastModified }));
    },

    /** Query published entries from server code. Works for code collections too. */
    find(query: CollectionQueryValue): Promise<Entry[]> {
      return ready().then(() => cols.queryEntries(query, { includeCode: true }));
    },

    /** Read a global's published data (site settings, header, footer). */
    async getGlobal<T = Record<string, unknown>>(slug: string): Promise<T | null> {
      await ready();
      try {
        const { entry } = await cols.getGlobalEntry(slug, { includeCode: true });
        return (entry.publishedData as T) ?? null;
      } catch {
        return null;
      }
    },

    /** Write an entry from server code, e.g. a contact form submission into a code collection. */
    async createEntry(collection: string, data: Record<string, unknown>) {
      await ready();
      return cols.createEntry(collection, { data, publish: true }, { includeCode: true });
    },
  };
}

export type Cms = ReturnType<typeof createCms>;

function text(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** The entry's search title: an explicit seoTitle field, else the collection's title field, else "title". */
function entryTitle(data: Record<string, unknown>, titleField: string | null | undefined): string {
  return text(data.seoTitle) || (titleField ? text(data[titleField]) : "") || text(data.title);
}

/** The first image field of the entry that has a value, in schema order. */
function entryImage(data: Record<string, unknown>, c: cols.Collection): string | null {
  for (const f of c.fields) {
    if (f.type !== "image" || f.archived) continue;
    const url = (data[f.key] as { url?: unknown } | null)?.url;
    if (typeof url === "string" && url) return url;
  }
  return null;
}
