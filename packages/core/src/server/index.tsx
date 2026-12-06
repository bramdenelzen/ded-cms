import "server-only";
import type { Metadata, MetadataRoute } from "next";
import { cache, type ReactNode } from "react";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { CmsConfig, ComponentMeta } from "../shared/config";
import { toAdminMeta, toComponentMeta } from "../shared/config";
import type { CollectionQueryValue, Entry } from "../shared/fields";
import { interpolate } from "../shared/fields";
import { MIGRATION_LOCK, ensureMigrated, sql } from "./db";
import { pendingIds, runPending } from "./content-migrations";
import { contentHealth, describeHealth } from "./content-health";
import { createHandler } from "./handler";
import * as cols from "./collections";
import * as pages from "./pages";
import { liveImage } from "./images";
import * as cached from "./cache";
import { fingerprint, flush, tags } from "./tags";
import { mergeResolved, resolveProps } from "./resolve";
import { RenderNodes } from "../render";
import { AdminRoot } from "../admin";
import { Empty, Page as AdminSection } from "../admin/primitives";
import { matchAdminPage, roleAllows, type AdminPageDefinition, type AdminRole } from "../shared/admin-pages";
import * as auth from "./auth";

export { HttpError } from "./auth";
export type { Collection, EntryRecord, FieldUsage } from "./collections";
export type { PageRecord } from "./pages";

/** Paths the CMS serves itself. Marketers can't create pages on them (see `pages.ts`). */
const CMS_PATHS = { admin: "/admin", api: "/api/cms/", media: "/api/cms/media/", preview: "/cms-preview" } as const;

type SlugProps = { params: Promise<{ slug?: string[] }> };
type AdminProps = {
  params: Promise<{ path?: string[] }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * The site's public origin without a trailing slash: `siteUrl` if given, else the host
 * the current request came in on (behind a proxy: `x-forwarded-host` / `x-forwarded-proto`).
 */
export async function siteOrigin(siteUrl?: string): Promise<string> {
  if (siteUrl) return siteUrl.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * Create the server side of the CMS for one Next.js app.
 *
 * ```ts
 * // src/cms.ts
 * import { createCms } from "@bramdenelzen/ded-cms/server";
 * import config from "../cms.config";
 * export const cms = createCms(config);
 * ```
 */
export function createCms(config: CmsConfig) {
  const components = new Map<string, ComponentMeta>(config.components.map((c) => [c.name, toComponentMeta(c)]));
  const g = globalThis as unknown as { __dedSynced?: Promise<void>; __dedMigrationCheck?: Promise<void>; __dedMigrationKey?: string };
  const migrationIds = Object.keys(config.migrations ?? {}).sort();
  // A deploy that changes code collections, or migrated content, must not read data cached by the previous one.
  cached.setCacheOptions({
    generation: fingerprint(JSON.stringify(config.collections ?? []) + "|" + migrationIds.join(",")),
  });

  /**
   * Content migrations run in the build (`ded-cms migrate`), never on a production request. In
   * `next dev` they run here, so developers don't have to, and content the code no longer knows is
   * logged. In production a skipped migration is logged as an error; admins see it in Content health.
   */
  async function checkMigrations() {
    if (process.env.NODE_ENV === "development") {
      const list = migrationIds.map((id) => ({ id, migration: config.migrations![id] }));
      const runs = await sql().begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(${MIGRATION_LOCK})`;
        return runPending(tx, list, (line) => console.log(line));
      });
      if (runs.length) {
        console.log(`ded-cms: applied ${runs.length} content migration(s)`);
        flush([tags.all()]);
      }
      const problems = describeHealth(await contentHealth(config));
      if (problems.length) {
        console.warn(
          `ded-cms: stored content the code doesn't know (add a migration, or see Content health in the admin):\n  - ${problems.join("\n  - ")}`,
        );
      }
    } else if (migrationIds.length) {
      const pending = await pendingIds(sql(), migrationIds);
      if (pending.length) {
        console.error(
          `ded-cms: ${pending.length} content migration(s) have not run on this database: ${pending.join(", ")}. ` +
            "Add `ded-cms migrate` to the build (\"build\": \"next build && ded-cms migrate\").",
        );
      }
    }
  }

  async function ready() {
    await ensureMigrated();
    g.__dedSynced ??= cols.syncCodeCollections(config.collections ?? []).catch((e) => {
      g.__dedSynced = undefined;
      throw e;
    });
    await g.__dedSynced;
    // Hot reloads keep globalThis: check again when the list of migrations changed.
    if (g.__dedMigrationKey !== migrationIds.join(",")) g.__dedMigrationCheck = undefined;
    g.__dedMigrationKey = migrationIds.join(",");
    g.__dedMigrationCheck ??= checkMigrations().catch((e) => {
      g.__dedMigrationCheck = undefined;
      throw e;
    });
    await g.__dedMigrationCheck;
  }

  function slugToPath(slug: string[] | undefined): string {
    return "/" + (slug ?? []).map((s) => decodeURIComponent(s).toLowerCase()).join("/");
  }

  /**
   * Pages render per request: content changes without a deploy, and the production build has no
   * database. `connection()` tells Next not to prerender, so app files don't need
   * `export const dynamic = "force-dynamic"`. The data reads behind it are cached (see `cache.ts`)
   * and cleared on publish, so a cached page view runs no database queries.
   */
  async function live() {
    await connection();
    await ready();
  }

  /** Everything a published URL renders. Once per request: generateMetadata and Page both call it. */
  const loadPath = cache(async (path: string) => {
    await live();
    if (!/^\/[a-z0-9\-/]*$/.test(path)) return null;
    const route = await cached.route(path);
    if (!route) return null;
    const entry = route.kind === "entry" ? await cached.findEntryById(route.collectionSlug, route.entryId) : null;
    if (route.kind === "entry" && !entry) return null;
    const resolved = await resolveProps(route.content.nodes, components, { draft: false, entry, read: cached.liveReader });
    return { route, entry, nodes: mergeResolved(route.content.nodes, resolved) };
  });

  function load(slug: string[] | undefined) {
    return loadPath(slugToPath(slug));
  }

  async function renderPage(slug: string[] | undefined) {
    const data = await load(slug);
    if (!data) return null;
    return <RenderNodes nodes={data.nodes} components={config.components} />;
  }

  async function metadata(slug: string[] | undefined): Promise<Metadata> {
    const data = await load(slug);
    if (!data) return {};
    const seo = data.route.content.seo ?? {};
    const entry = data.entry;
    const collection = data.route.kind === "entry" ? await cached.getCollection(data.route.collectionSlug) : null;
    // Template SEO texts may use {field} tokens, e.g. "Latest: {title}".
    const fill = (t: string | undefined) => (t && entry ? interpolate(t, entry, collection?.fields) : t);
    const title = fill(seo.title) || (entry ? entryTitle(entry.data, collection?.titleField) : "") || data.route.page.title;
    const description = fill(seo.description) || (entry ? text(entry.data.seoDescription ?? entry.data.excerpt ?? entry.data.description) : "");
    // A template's search image is shared by all entries, so prefer the entry's own image (e.g. its cover).
    // The page's own search image is read live too: a replaced or deleted file must not linger in previews.
    const seoImage = seo.image ? await liveImage(seo.image, cached.getMedia) : null;
    const imageUrl = (entry && collection ? entryImage(entry.data, collection) : null) ?? seoImage?.url ?? null;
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
  }

  /**
   * Header, footer and everything else marketers put around the page content in the site layout.
   * Without a published layout it renders just the page.
   */
  async function Layout({ children }: { children: ReactNode }) {
    await live();
    const nodes = (await cached.layout())?.nodes;
    if (!nodes) return <>{children}</>;
    const resolved = await resolveProps(nodes, components, { draft: false, read: cached.liveReader });
    return <RenderNodes nodes={mergeResolved(nodes, resolved)} components={config.components} outlet={children} />;
  }

  async function Page({ params }: SlugProps) {
    const page = await renderPage((await params).slug);
    if (!page) notFound();
    return page;
  }

  /** The logged-in admin user of this request (session cookie), or null. */
  async function getUser(): Promise<auth.User | null> {
    await ready();
    return auth.userForSession((await cookies()).get(auth.SESSION_COOKIE)?.value);
  }

  async function AdminPage({ params, searchParams }: AdminProps) {
    const { path = [] } = await params;
    const meta = toAdminMeta(config);
    const match = matchAdminPage(config.admin?.pages, path);
    if (!match) return <AdminRoot meta={meta} path={path} />;
    return (
      <AdminRoot meta={meta} path={path}>
        {await customAdminPage(match.page, match.rest, (await searchParams) ?? {})}
      </AdminRoot>
    );
  }

  /**
   * A developer's admin page, rendered only for a session with the page's role. The admin checks
   * the login in the browser too, but this page's server code runs before that, so the check that
   * keeps its data private has to happen here: without it, the page is never even loaded.
   */
  async function customAdminPage(
    page: AdminPageDefinition,
    rest: string[],
    searchParams: Record<string, string | string[] | undefined>,
  ): Promise<ReactNode> {
    const user = await getUser();
    // Logged out: the admin shows its login screen instead of this, and refreshes after login.
    // Seen only when the browser still thinks it is logged in, e.g. after the session expired.
    if (!user) {
      return (
        <AdminSection>
          <Empty title="Your session has ended">
            <a className="btn btn-primary" href={CMS_PATHS.admin}>
              Log in again
            </a>
          </Empty>
        </AdminSection>
      );
    }
    if (!roleAllows(user.role, page.role)) {
      return (
        <AdminSection>
          <Empty title="You don't have access to this page">
            <p className="small">Ask an admin if you need it.</p>
          </Empty>
        </AdminSection>
      );
    }
    const { default: Component } = await page.load();
    return <Component user={user} path={rest} searchParams={searchParams} />;
  }

  async function sitemap(opts: { baseUrl?: string } = {}): Promise<MetadataRoute.Sitemap> {
    await live();
    // Next calls this with its own props, so only trust a string baseUrl.
    const base = typeof opts?.baseUrl === "string" ? opts.baseUrl.replace(/\/$/, "") : await siteOrigin(config.siteUrl);
    const items = await cached.listPublicPaths();
    return items.map((i) => ({ url: base + (i.path === "/" ? "/" : i.path), lastModified: i.lastModified }));
  }

  async function robots(): Promise<MetadataRoute.Robots> {
    await connection();
    return {
      rules: {
        userAgent: "*",
        // Media is served under the API path; keep it crawlable so search images work.
        allow: ["/", CMS_PATHS.media],
        disallow: [CMS_PATHS.admin, CMS_PATHS.api, CMS_PATHS.preview],
      },
      sitemap: `${await siteOrigin(config.siteUrl)}/sitemap.xml`,
    };
  }

  return {
    /** Route handlers for app/api/cms/[...path]/route.ts */
    handlers: createHandler(config, ready),

    /** Serializable config for the admin panel (no render functions). */
    adminMeta: () => toAdminMeta(config),

    /** Render the published page for a catch-all route. Returns null when nothing lives at that path. */
    renderPage,

    /** Metadata for a catch-all route. Returns `{}` when nothing lives at that path. */
    metadata,

    // ---- Next.js file exports: the app re-exports these, one line per file ----

    /** Wrap `{children}` with it in `app/(site)/layout.tsx`: renders the marketer-built site layout. */
    Layout,

    /** `export default cms.Page` in `app/(site)/[[...slug]]/page.tsx`. Calls `notFound()` for unknown paths. */
    Page,

    /** `export const generateMetadata = cms.generateMetadata` next to `cms.Page`. */
    generateMetadata: async ({ params }: SlugProps): Promise<Metadata> => metadata((await params).slug),

    /**
     * `export default cms.AdminPage` in `app/(cms)/admin/[[...path]]/page.tsx`. Also renders the
     * custom pages in `admin.pages`, after checking the session and role on the server.
     */
    AdminPage,

    /** The logged-in admin user of this request (from the session cookie), or null. For server code. */
    getUser,

    /**
     * The logged-in admin user with at least `role`, or an `HttpError` (401 logged out, 403 role too low).
     * Call it first in every server action and route handler of a custom admin page: they are public
     * endpoints, so the page's own check doesn't cover them.
     */
    async requireUser(role: AdminRole): Promise<auth.User> {
      const user = await getUser();
      if (!user) throw new auth.HttpError(401, "Please log in");
      if (!roleAllows(user.role, role)) throw new auth.HttpError(403, "You don't have permission to do this");
      return user;
    },

    /** `export default cms.robots` in `app/robots.ts`. Keeps crawlers out of the admin, API and preview. */
    robots,

    /**
     * Every public URL: published pages and live collection entries.
     * `export default cms.sitemap` in `app/sitemap.ts`. Pass `baseUrl` to override the origin.
     */
    sitemap,

    /** Query published entries from server code. Works for code collections too. */
    find(query: CollectionQueryValue): Promise<Entry[]> {
      return live().then(() => cached.queryEntries(query, { includeCode: true }));
    },

    /** Read a global's published data (site settings, header, footer). */
    async getGlobal<T = Record<string, unknown>>(slug: string): Promise<T | null> {
      await live();
      return (await cached.getGlobal(slug)) as T | null;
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
