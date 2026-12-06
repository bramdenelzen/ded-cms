# Architecture

## The split of responsibilities

| Owned by | Lives in | Examples |
| --- | --- | --- |
| Developers | Code (client repo) | Components (including the header and footer), their fields and previews, code collections, white-label config |
| Marketers | Postgres | Pages, the site layout (header, footer, menus), collections and their schemas, entries, globals, media |
| The agency | `@bramdenelzen/ded-cms` | The CMS itself, shared by all clients |

A new component ships with a deploy. A new collection or field never needs a deploy.

## Why marketer schemas are data, not code

Payload-style CMSs generate database tables from a config file, so only developers can change the schema. Here, collection schemas are rows in `cms_collections.fields` (JSON) and entries are JSON in `cms_entries.data`. Postgres JSONB keeps filtering and sorting fast enough for marketing sites, and nothing needs a migration when a marketer adds a field. Serverless hosting is not a problem: the schema is read from the database on each request.

The trade-off: marketer data is not typed at compile time. Components treat `entry.data` as all-optional.

## Data model

| Table | Holds |
| --- | --- |
| `cms_users`, `cms_sessions` | Accounts (bcrypt), roles, 30-day session cookies |
| `cms_collections` | Slug, name, kind (`collection`/`global`), source (`admin`/`code`), fields, title field, base path, admin view (`hidden`/`inbox`, code collections only). Inbox display options (`inbox.title/preview/detail`) are not stored: they come from `cms.config.ts` via the admin meta, `detail` as a client component reference |
| `cms_entries` | `data` (draft) and `published_data` (live), slug, publish time, `read_at` (inboxes) |
| `cms_pages` | `path`, `template_for` or `is_layout` (exactly one), `draft` and `published` page trees |
| `cms_media` | File metadata, the storage key and (on Vercel Blob) the file's URL; bytes live on disk in `MEDIA_DIR` or in Blob (see "Media storage") |
| `cms_migrations` | Applied core table changes (`server/db.ts`), applied by `ded-cms migrate` in the build, and on the first request as a fallback; both hold an advisory lock |
| `cms_content_migrations`, `cms_content_migration_rows` | Applied content migrations (the app's `migrations/` files) in order, with a hash of each file, and the old value of every row each one changed (for `migrate:revert`) |

Draft and published versions are separate columns, so editing never touches the live site until Publish.

## Package and app

`@bramdenelzen/ded-cms` holds all CMS behaviour behind a small facade (`createCms`, `AdminLayout`, `PreviewRoot`, `withDedCms`). A client app only re-exports it from the route files Next.js requires, plus its own components and config, so upgrading a client is a version bump. See "Project wiring" in `packages/core/AGENTS.md` for the file list and what has to stay in the app.

## A page is a tree

```json
{ "nodes": [{ "id": "a1", "type": "section", "props": { "background": "soft" },
              "slots": { "content": [{ "id": "b2", "type": "text", "props": { "body": "Hi" } }] } }],
  "seo": { "title": "Home" } }
```

## Rendering

- **Live site**: `app/(site)/[[...slug]]/page.tsx` re-exports `cms.Page`, which calls `cms.renderPage(slug)`. The server finds the page (or the collection entry for template URLs), resolves `collectionQuery`, `entry` and `$bind` props against the database, then renders the tree with `RenderNodes` as Server Components.
- **Editor canvas**: an iframe on `/cms-preview` renders the same tree with the same components as a Client Component. The editor sends the tree by `postMessage` on every change, so typing shows instantly. Collection data is resolved by `POST /api/cms/resolve` (debounced) and merged in.
- **Entry pages**: a collection with a base path (`/blog`) and a published template page serves each published entry at `<basePath>/<slug>`. A normal page at the same path wins. `cms.sitemap()` lists pages and live entries; it is read per request because builds have no database.
- **Site layout**: one row in `cms_pages` with `is_layout` holds the header and footer around every page. Its tree contains exactly one built-in `$content` node at the root, where `cms.Layout` renders the page (and where the editor canvas shows a placeholder). The server rejects a layout without it, and a normal page with it.
- **Per-request rendering, cached data**: every facade method that reads marketer data calls Next's `connection()` first, so routes using it are rendered on demand without `export const dynamic` in the app. The data behind them is cached (see "Caching" below), so a repeat view runs no database queries.
- **Admin**: `AdminLayout` holds the session, sidebar and collection list in a client provider, and `cms.AdminPage` renders only the view for the URL. Next.js renders a fresh page for every new `[[...path]]` but keeps layouts mounted, so the shell never reloads on navigation. Views load their first data with `useLoad`, which suspends; navigation is a React transition, so the previous view stays up until the next one is complete (no empty view that fills in).
- **Custom admin pages**: `admin.pages` in `cms.config.ts` (`shared/admin-pages.ts`). `cms.AdminPage` matches the URL against them (longest path first) and renders the page on the server as the children of the client `AdminRoot`, so it sits in the same shell as the built-in views. The admin checks the login in the browser (`auth/me`), but a Server Component page runs before that, so `cms.AdminPage` reads the session cookie and checks the page's role first and only then calls `load()`: without a session, the response carries none of the page's data. After logging in, the admin calls `router.refresh()` so the server renders the page with the new session. The browser gets the page list without the loaders (`toAdminMeta`). Server actions are separate endpoints and check with `cms.requireUser`. The UI kit (`admin/kit.tsx`, export `admin/ui`) re-exports the markup-only parts from `admin/primitives.tsx`, which has no `"use client"` so Server Components can use them, plus the interactive ones from `ui.tsx`; `test/unit/admin-pages.test.tsx` locks its export list.
- **Small screens**: below 900px the sidebar is a drawer behind a menu button; below 1100px the page editor shows only the canvas, with the component gallery/layers and the settings panel as drawers (tapping a component on the canvas opens its settings). Drag and drop needs a mouse, so on touch screens components are added by tapping them in the gallery. Breakpoints are listed at the "Small screens" section of `admin.css`; `e2e/tests/responsive.spec.ts` covers phone and tablet widths.
- **Gallery thumbnails**: `/cms-preview?component=<name>&example=0` renders one example, scaled down.

The iframe isolates the site's CSS from the admin's CSS. Drag and drop uses native HTML5 drag events, which cross from the admin document into the same-origin iframe.

## Caching

Published reads go through `unstable_cache` (`server/cache.ts`) and are cleared with `revalidateTag(tag, { expire: 0 })` when something changes (`server/tags.ts`). `unstable_cache` was chosen over `'use cache'` so the package keeps working on Next 15 and needs no `cacheComponents` switch in client apps.

The cache is a graph, not one entry per page. Each piece of data is its own entry, tagged with what it depends on:

| Cached read | Tags |
| --- | --- |
| Route lookup for a URL (page tree, or entry template tree) | `path:<path>`, `base:<parent path>` |
| Site layout tree | `layout` |
| A component's collection query | `collection:<slug>`, `schema:<slug>` |
| A component's entry pick, an entry page's entry | `entry:<id>`, `collection:<slug>`, `schema:<slug>` |
| Collection schema (field maps, title field) | `schema:<slug>` |
| Globals, `cms.find` | `collection:<slug>`, `schema:<slug>` |
| Sitemap | `sitemap` |
| A media item (file URL, size, alt text) | `media:<id>` |

Every entry also carries `all`, which `POST /api/cms/cache/clear` (admins) flushes, e.g. after restoring a database backup. All tags are prefixed `ded-cms:`.

Writes flush what they changed, in `collections.ts`, `pages.ts` and `inbox.ts`, so the admin API and `cms.createEntry` behave the same:

| Write | Flushes |
| --- | --- |
| Publish, unpublish or delete an entry; change a published entry's slug | `entry:<id>`, `collection:<slug>`, `base:<basePath>`, `sitemap` |
| Publish, unpublish or delete a page | `path:<path>`, `sitemap` |
| Move a published page | `path:<old>`, `path:<new>`, `sitemap` |
| Publish or unpublish the layout | `layout` |
| Publish or unpublish a template | `schema`, `collection`, `base` of its collection |
| Create, update or delete a collection, or change its fields | `schema`, `collection`, old and new `base` |
| Delete a form submission | `entry:<id>`, `collection:<slug>` |
| Edit a media item's alt text, replace its file, or delete it | `media:<id>` |
| Draft saves, revert, uploading a new file, users, inbox read state | nothing |

Because a component's data is cached apart from the page it sits on, a nested change needs no walk up the tree: publishing an entry clears the queries and picks that read it (on any page, in the layout, inside any slot), and the page and layout trees around them stay cached. Only reads that embed the changed data are cleared, such as an entry page's route when the entry appears or disappears.

Images work the same way. A page or entry stores a copy of the image it uses (`{ id, url, alt, width, height }`), but the site and the editor preview show it live from the media library (`server/images.ts`): each image reads its media item through its own cached read, tagged `media:<id>`. So an alt text edit, a replaced file or a deleted file shows on every page, list, entry page, global and search image that uses it, and clears only that one media item. A deleted item shows as no image. Alt text can be set per placement (`customAlt: true`), because good alt text depends on context; without it the library's alt text is used. Images saved before `customAlt` existed keep their own alt text only while the library has none.

A replaced file gets a new URL (`/api/cms/media/file/<id>/v2-<name>`): files are served with a one-year `immutable` header and Next.js image optimization caches resized copies per URL, so reusing the URL would keep showing the old file. The version is in the path, not a query string, because Next 16 rejects local image URLs with query strings unless `images.localPatterns` allows them.

Rules that keep this correct:

- Drafts, the editor preview (`/api/cms/resolve`) and the admin never read through the cache. `resolveProps` takes a `read` source: `liveReader` on the site, direct reads otherwise.
- Cached reads are never nested: Next.js bypasses an `unstable_cache` called inside another one.
- A write that changes what the live site shows must flush its tags. `test/db/cache.test.tsx` covers each case with a tag-aware fake of `next/cache`; `e2e/tests/cache.spec.ts` checks the real cache in a production build.
- Cached values pass through JSON, so they must be plain data.
- The cache key includes a fingerprint of the code collections, so a deploy that changes them doesn't read old schemas.
- A write that lands while a cached read is running would otherwise let the read store data from before the write, after the write cleared it. Each process counts its flushes; a read that sees the count change is not stored and is read again directly.
- Next.js ignores tags over 256 characters (with only a warning), so a tag that would be longer (a deep path) is cut to 180 characters plus a hash of the whole tag.
- Entries have no time limit (`revalidate: false`): they change only when a write revalidates their tags. Data written outside the core (SQL by hand, a restored backup) stays cached until an admin calls `POST /api/cms/cache/clear`.

Tests: `test/db/cache.test.tsx`, `test/db/cache-edges.test.tsx` and `test/db/media-cache.test.tsx` cover each write and its edge cases; `e2e/tests/cache.spec.ts` and `e2e/tests/images.spec.ts` check them in a production build. `cache-edges` also lists every write route in `handler.ts` as clearing or not, so a new route fails the suite until someone decides. Removing any `flush` call makes at least one test fail.

Limits: in Docker (`next start`) the default Next.js cache lives on the server's disk, and `revalidateTag` only clears it on the instance that ran the write, so running more than one container needs a shared `cacheHandler` (for example Redis). On Vercel the data cache is shared by all instances and `revalidateTag` clears it everywhere, so no handler is needed. The in-flight write check above only sees writes in its own process, so with several instances a read racing a publish on another instance can stay old until the next write to the same data or a cache clear. Rendering still happens per request; only the database work is cached.

## Media storage

`server/storage.ts` has two backends behind one interface: local disk (`MEDIA_DIR`) and Vercel Blob, chosen by `BLOB_READ_WRITE_TOKEN` (override with `CMS_MEDIA_STORAGE`). Serverless hosts have no lasting disk, so they need Blob.

| | Local disk | Vercel Blob |
| --- | --- | --- |
| Storage key | the media id (one file, replaced in place) | `media/<id>/<name>`, `media/<id>/v<n>-<name>` after a replace |
| URL | `/api/cms/media/file/<id>/…`, served by the CMS with a sandboxing CSP | the Blob CDN URL (`file_url`), on its own domain |
| Upload | the admin posts the file as a form | `POST media/uploads` returns a token for one path; the browser puts the file in Blob, then `POST media` with `{ pathname }` records it |

Direct uploads exist because Vercel functions refuse request bodies over 4.5 MB, below the 20 MB limit. The token only allows the file's type, 20 MB and one path, for 15 minutes. Recording checks the stored file again (it must exist, with an allowed type and size; a disallowed file is deleted), so the browser can't record a file it didn't upload. Server-side uploads (`uploadMedia`, the seed scripts' form posts) write to Blob directly. Rows from before storage keys (`storage_key` null) are local files named by id; on Blob, the old file route redirects to `file_url`. Each replaced file gets a new key and the old one is removed, so a Blob URL never changes content and can be cached for a year. An upload that never gets recorded leaves an unused file in Blob.

## Content migrations

Marketer data needs no migrations (see above), but developer-owned names are stored in it: component names, prop keys and slot names in page trees, field keys in code collection entries. A rename in code alone orphans that content. A content migration is a file in the app's `migrations/` folder (`defineMigration`, `src/migrations/`) that describes steps (`renameComponent`, `renameProp`, `transformEntries`…); `server/content-migrations.ts` applies them to every stored tree and entry.

- **When**: `ded-cms migrate` (the `bin` of the package, `src/cli/`) runs in the build, after `next build`, so a failed build leaves the database alone and a failed migration fails the deploy. Docker runs it in a one-off service before the app starts. `next dev` runs pending ones on the first request. Production requests never migrate content; they log an error when a migration in the code hasn't run.
- **All or nothing**: one transaction holds the migration lock and applies the core's table changes and every pending content migration. Any error rolls all of it back.
- **Eager, not on read**: stored props are read in many places (render, editor, `/api/cms/resolve`, the field usage check, bindings), so translating old shapes on every read would have to be repeated in each, forever. Rewriting the rows once keeps one shape in the database.
- **Loading**: the CLI loads the migration files with jiti (TypeScript, no build step) and checks that the generated `migrations/index.ts` lists exactly those files. The app imports the same index through `cms.config.ts`.
- **Vercel previews** skip migrations unless `CMS_MIGRATE_PREVIEW=1`, because a preview shares the production database by default.
- **Stale editors**: `GET pages/:id` adds the content version (the last migration's `seq`) to the draft as `v`; the editor sends it back on save. A save with an older `v` gets the missed migrations applied before it is stored (`migrateStaleDraft` in `pages.ts`), from the app's `config.migrations`; if one isn't there any more, the save is refused with 409 and the editor asks for a reload. `v` is never stored.
- **Cache**: the data cache key includes the list of migration ids, so a deploy with new migrations never reads trees cached before them. `migrate:down` and `migrate:revert` run outside a deploy, so clear the cache after them.
- **Undo**: `migrate:down <id>` runs the last migration's `down`; `migrate:revert <id>` restores the stored old values of the rows it changed, except rows whose current value no longer matches what the migration wrote (edited since).
- **Content health** (`GET /api/cms/health`, admins, `server/content-health.ts`) lists pending migrations and stored component names, props, slots and code collection fields the code doesn't know.

Tests: `test/unit/migration-ops.test.ts` (each step on trees), `test/db/content-migrations.test.ts` (runs, rollback, encryption, revert, down, stale saves, health, the CLI).

## Field deletion check

`DELETE /api/cms/collections/:slug/fields/:key` refuses (409) while the field is in use:

- any entry has a non-empty value in `data` or `published_data` (empty = `null`, `""`, `[]`, `false`)
- any page filters, sorts or explicitly shows it (a `map` choice) in a collection query or entry pick, or a template binds a prop to it
- it is the collection's title field

`GET …/fields/:key/usage` returns the same report for the UI. Archiving a field hides it from forms but keeps its data. Changing a field's type is blocked by the same check. Deleting a collection requires zero entries and no page references.

## Security notes

- Every mutating API call requires the `x-ded-cms: 1` header (CSRF: browsers can't send custom headers cross-site without CORS).
- Session cookies are `HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS.
- Media is served with a sandboxing `Content-Security-Policy` so uploaded SVGs can't run scripts. On Vercel Blob, files are served from the Blob domain instead: an SVG opened there runs on that domain, which holds no CMS cookies, never on the site's origin.
- Rich text is Markdown rendered without raw HTML. The admin edits it in a formatted editor (TipTap with `@tiptap/markdown`) that reads and writes Markdown, so storage and rendering do not depend on the editor. Saving re-serializes the Markdown, which may normalize syntax (e.g. `*` bullets become `-`); the rendered result is the same.
- Code collection fields marked `encrypted` are stored as `{ "$enc": "v1.<key id>.<iv>.<tag>.<ciphertext>" }` (AES-256-GCM, `server/encryption.ts`). The collection slug and field key are the associated data, so a value moved to another field doesn't decrypt. Values are decrypted when rows are read (`rowToEntry`, the inbox list), and left out of search, filters and sorting. The live-site data cache (`cache.ts`) stores them still encrypted and decrypts after the read, because Next.js may keep that cache on disk.
- Not yet done: login rate limiting, password reset by email, audit log.

## Known limits of v1

- Pages render on each request; only their data is cached (no full-page or CDN caching yet). Multi-instance hosting needs a shared Next.js cache handler.
- No localization, scheduled publishing, approval workflow or version history beyond draft/published.
- The editor canvas captures clicks to select components, so interactive parts (dropdown menus, the mobile menu button) only preview by hovering.
- Inline text editing on the canvas is not built; text is edited in the side panel with instant preview.
- Media is stored on local disk (a Docker volume) or Vercel Blob. Other object stores (S3) would be another backend in `server/storage.ts`.
