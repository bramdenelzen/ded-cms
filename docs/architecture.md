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
| `cms_media` | File metadata; bytes live on disk in `MEDIA_DIR` |
| `cms_migrations` | Applied schema migrations (run automatically on first request, with an advisory lock) |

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
- **Per-request reads**: every facade method that reads marketer data calls Next's `connection()` first, so routes using it are rendered on demand without `export const dynamic` in the app.
- **Admin**: `AdminLayout` holds the session, sidebar and collection list in a client provider, and `cms.AdminPage` renders only the view for the URL. Next.js renders a fresh page for every new `[[...path]]` but keeps layouts mounted, so the shell never reloads on navigation. Views load their first data with `useLoad`, which suspends; navigation is a React transition, so the previous view stays up until the next one is complete (no empty view that fills in).
- **Gallery thumbnails**: `/cms-preview?component=<name>&example=0` renders one example, scaled down.

The iframe isolates the site's CSS from the admin's CSS. Drag and drop uses native HTML5 drag events, which cross from the admin document into the same-origin iframe.

## Field deletion check

`DELETE /api/cms/collections/:slug/fields/:key` refuses (409) while the field is in use:

- any entry has a non-empty value in `data` or `published_data` (empty = `null`, `""`, `[]`, `false`)
- any page filters, sorts or explicitly shows it (a `map` choice) in a collection query or entry pick, or a template binds a prop to it
- it is the collection's title field

`GET …/fields/:key/usage` returns the same report for the UI. Archiving a field hides it from forms but keeps its data. Changing a field's type is blocked by the same check. Deleting a collection requires zero entries and no page references.

## Security notes

- Every mutating API call requires the `x-ded-cms: 1` header (CSRF: browsers can't send custom headers cross-site without CORS).
- Session cookies are `HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS.
- Media is served with a sandboxing `Content-Security-Policy` so uploaded SVGs can't run scripts.
- Rich text is Markdown rendered without raw HTML. The admin edits it in a formatted editor (TipTap with `@tiptap/markdown`) that reads and writes Markdown, so storage and rendering do not depend on the editor. Saving re-serializes the Markdown, which may normalize syntax (e.g. `*` bullets become `-`); the rendered result is the same.
- Code collection fields marked `encrypted` are stored as `{ "$enc": "v1.<key id>.<iv>.<tag>.<ciphertext>" }` (AES-256-GCM, `server/encryption.ts`). The collection slug and field key are the associated data, so a value moved to another field doesn't decrypt. Values are decrypted when rows are read (`rowToEntry`, the inbox list), and left out of search, filters and sorting.
- Not yet done: login rate limiting, password reset by email, audit log.

## Known limits of v1

- Pages render dynamically on each request (no ISR yet). Fine for most marketing sites; add caching with `revalidateTag` on publish next.
- No localization, scheduled publishing, approval workflow or version history beyond draft/published.
- The editor canvas captures clicks to select components, so interactive parts (dropdown menus, the mobile menu button) only preview by hovering.
- Inline text editing on the canvas is not built; text is edited in the side panel with instant preview.
- Media is stored on local disk (a Docker volume). Swap in S3 or similar for multi-instance hosting.
