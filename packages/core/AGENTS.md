# ded-cms: instructions for AI agents and developers

ded-cms is a Next.js native CMS. **Developers write React components. Marketers build pages from them in a visual editor, and own all content data**: collections (blog posts, team members…), their schemas, globals (site settings) and pages.

This file is the contract for writing code in a client project that uses `@bramdenelzen/ded-cms`. Read it fully before adding or changing a component.

## Golden rules

1. **Never rename a component `name`, a field key or a slot without a migration.** Pages store them as JSON; a rename in code alone orphans saved content (the component stops rendering, the value is gone). Rename it in code *and* add a migration file in the same commit (see "Changing a component after launch").
2. **Components must be isomorphic.** They render in Server Components (live site) and in a Client Component (editor canvas). Do not use `async` components, `server-only` modules, database calls, `fs`, `cookies()`/`headers()`, or browser-only APIs during render. Hooks are fine only if the file has `"use client"`; prefer plain components.
3. **Every field may be empty.** Marketers can leave optional fields blank and add components before filling them. Render something sensible (or nothing) for `""`, `null` and `[]`.
4. **Do not hardcode marketer data.** Collection schemas belong to marketers. A component that shows collection entries must treat every `entry.data` field as optional and unknown.
5. **One folder per component, one job per file**: `component.tsx` (React), `styles.module.css` (CSS Modules), `definition.ts` (CMS link only). Register every definition in `src/components/cms/index.ts`, or it will not appear in the editor.
6. **Give every component at least one example.** Examples are the previews marketers pick from in the gallery, like Storybook stories. The first example is also used as the initial content when a component is dropped on a page.

## Anatomy of a component

Every component is a folder with three files, each with one job:

```
src/components/cms/quote/
  component.tsx       the React component: markup only, no CMS code
  styles.module.css   its styles (CSS Modules)
  definition.ts       the link to the CMS: name, fields, slots, preview examples
```

**component.tsx** is a plain React component with its own props type. It may import types such as `ImageValue` from `@bramdenelzen/ded-cms` and the `RichText` helper from `@bramdenelzen/ded-cms/render`, nothing else from the CMS.

```tsx
import type { ImageValue } from "@bramdenelzen/ded-cms";
import styles from "./styles.module.css";

export interface QuoteProps {
  text: string;
  author: string;
  photo: ImageValue | null;
  tone: "light" | "dark";
}

export function Quote({ text, author, photo, tone }: QuoteProps) {
  return (
    <figure className={`${styles.quote} ${styles[tone]}`}>
      <blockquote>{text}</blockquote>
      {author && <figcaption className={styles.author}>{author}</figcaption>}
      {photo && <img className={styles.photo} src={photo.url} alt={photo.alt} />}
    </figure>
  );
}
```

**styles.module.css** holds every style of the component. Use the site's CSS variables (`var(--ink)`, `var(--muted)`…) and the shared primitives `.container` and `.button` from the global stylesheet; nothing component-specific goes in the global CSS.

```css
.quote { padding: 48px 0; }
.light { background: var(--paper); }
.dark { background: var(--ink); color: #fff; }
.author { color: var(--muted); }
.photo { border-radius: 50%; width: 48px; }
```

**definition.ts** contains no markup and no styling. It only tells the CMS how marketers configure the component:

```ts
import { defineComponent, f } from "@bramdenelzen/ded-cms";
import { Quote } from "./component";

export const quote = defineComponent({
  name: "quote",                 // kebab-case, unique; rename only with a migration
  label: "Quote",                // shown in the editor
  category: "Content",           // gallery group
  description: "A highlighted quote with the person who said it.",
  fields: {
    text: f.textarea({ required: true }),
    author: f.text(),
    photo: f.image(),
    tone: f.select({
      options: [
        { label: "Light", value: "light" },
        { label: "Dark", value: "dark" },
      ],
      default: "light",
    }),
  },
  examples: [
    { name: "Light", props: { text: "It just works.", author: "Sam, Marketing" } },
    { name: "Dark", props: { text: "We ship pages in minutes now.", tone: "dark" } },
  ],
  render: Quote,
});
```

Finally, add `quote` to the `components` array in `src/components/cms/index.ts`.

TypeScript checks that the component's props match the fields: if `tone` offered a `"blue"` option that `QuoteProps` doesn't accept, or a field were a `number` where the component expects a `string`, `render: Quote` fails to compile. Field keys map one-to-one to prop names.

## Field types

| Builder | Prop type in `render` | Editor control | Notes |
| --- | --- | --- | --- |
| `f.text()` | `string` | single line | `placeholder`, `default` |
| `f.textarea()` | `string` | multi line | |
| `f.richText()` | `string` (Markdown) | formatted text editor (toolbar + "Markdown" source toggle) | Stored as Markdown. Render with `<RichText value={...} />`. The editor offers only what `RichText` renders: headings, bold, italic, inline code, links, lists, quotes, code blocks, dividers. Raw HTML is not rendered. |
| `f.number()` | `number` | number input | `min`, `max` |
| `f.boolean()` | `boolean` | switch | |
| `f.date()` | `string` (`YYYY-MM-DD`) or `""` | date picker | |
| `f.select({ options })` | union of option values | dropdown | Use `default`. |
| `f.image()` | `ImageValue \| null` | media library picker | `{ id, url, alt, width, height }` |

Images always arrive live from the media library: the current file URL, size and alt text, or `null` when the file was deleted. That holds for image props, images in lists, entry image fields (`entry.data`, mapped `entry.fields`, bindings) and `cms.find` / `cms.getGlobal`. Render `image.url` and `image.alt` as given; always handle `null`. A replaced file has a new URL, so it is safe with `next/image`.
| `f.link()` | `LinkValue \| null` | label + URL + new tab | `{ href, label, newTab? }` |
| `f.list({ fields })` | `Array<{...}>` | repeatable rows | `itemLabel` names the field used as row title |
| `f.menu({ depth })` | `MenuItem[]` | nested menu tree | Navigation with dropdowns. `depth` levels, default 3. See "Site layout". |
| `f.collectionQuery()` | `Entry[]` | collection + filters + sort + limit | Resolved on the server before render. `collection: "blog"` locks it to one collection. |
| `f.entry()` | `Entry \| null` | pick one entry | `collection` locks it. |

All builders accept `label`, `description` (help text) and `required`.

`Entry` is `{ id, collection, slug, url, data, fields, publishedAt }`. `url` is set when the collection has its own pages. `data` follows the marketer's schema, so type it with all-optional fields:

```ts
type Post = { title?: string; excerpt?: string; cover?: ImageValue | null };
(posts as Entry<Post>[]).map((p) => p.data.title ?? "Untitled");
```

### Let marketers pick what each item shows (`map`)

Don't hardcode keys like `post.data.cover`: marketers own the schema and may call it `image` or `photo`. Declare a `map` instead. Each slot gets a dropdown in the editor ("Show in each item") listing the collection's compatible fields, and the server puts the values in `entry.fields`, typed:

```ts
posts: f.collectionQuery({
  map: {
    title: { kind: "text", default: ["title", "name"] },
    description: { kind: "text", label: "Description", default: ["excerpt", "description"] },
    image: { kind: "image", default: "cover" },
    date: { kind: "date", default: "date" },
  },
}),
// component props: posts: Entry<Record<string, unknown>, { title: string; description: string; image: ImageValue | null; date: string }>[]
```

| `kind` | Value in `entry.fields` | Collection field types offered |
| --- | --- | --- |
| `text` | `string` | text, textarea, select |
| `richText` | `string` (Markdown) | richText, textarea, text |
| `date` | `string` | date |
| `image` | `ImageValue \| null` | image |
| `number` | `number \| null` | number |
| `boolean` | `boolean` | boolean |

`default` is used until the marketer picks something; the first key that exists with a compatible type wins. A slot set to "Nothing" (or with no match) gets the empty value. `f.entry()` takes the same `map`. Slot names are stored with the page, so treat them like field keys: rename them only with a migration.

Sample `Entry[]` objects (with `fields` filled in) can go straight into `examples` so the gallery shows a realistic preview (see `post-list/definition.ts`).

## Slots: components inside components

A slot is an area where marketers drop other components. Each slot arrives as a `ReactNode` prop with the slot's name:

```tsx
// section/component.tsx
export interface SectionProps {
  background: "white" | "soft";
  content: ReactNode;          // the "content" slot
}
export function Section({ background, content }: SectionProps) {
  return <section className={styles[background]}>{content}</section>;
}

// section/definition.ts
export const section = defineComponent({
  name: "section",
  fields: { background: f.select({ options: [/* … */] }) },
  slots: { content: { label: "Content" } },
  // Optional: restrict what may go in a slot
  // slots: { content: { label: "Content", allow: ["text", "picture"] } },
  render: Section,
});
```

A slot and a field can't share a name. `allowIn: { root: false }` means "only inside slots", `allowIn: { slots: false }` means "only directly on the page".

## Template pages (collection entries with their own URL)

When a marketer gives a collection a base path such as `/blog`, every entry gets a URL (`/blog/<slug>`) rendered with a template page they design in the editor. In a template, marketers fill props from the entry in three ways:

- **Use entry field** on a text, textarea, rich text, date, number or image field. The dropdown only offers entry fields of a compatible type (image fields only for an image, for example).
- **Link fields bind per part**: the label and the URL each can come from an entry field (the URL also from "Entry page URL"). Collections have no link field type, so a whole link is never bound.
- **`{field}` tokens** in any text, link label/URL, and the template's SEO title and description, e.g. `Nieuwste {title}`. Use "Insert entry field…" or type them. `{slug}` and `{$url}` always exist. Unknown keys stay as typed; empty fields become `""`; select fields show their option label. Values are inserted as plain text (React escapes them), and `javascript:`/`data:` URLs are replaced with `#`.

The server resolves all of this before render, so the prop gets plain values. Components need nothing special for this; just make sure the fields an article layout needs exist (see `post-header/` in the example app).

Entries are live only when the entry is published, has a slug, and the template page is published; until then `entry.url` is `null` (link to `"#"` or hide the link). Search tags for an entry page come from the template's SEO settings, falling back to the entry: title from a `seoTitle` field or the collection's title field, description from `seoDescription`, `excerpt` or `description`, and the social image from the entry's first filled image field.

### Sitemap

`cms.sitemap` lists every published page and every live entry (pages and templates marked "hide from search engines" are left out). `app/sitemap.ts` is one line: `export default cms.sitemap`. URLs use `siteUrl` from the config, or the host of the request when it isn't set. Everything that reads marketer data renders per request (the core calls Next's `connection()`), because content changes without a deploy and the production build has no database. Do not use `generateStaticParams` for CMS routes for the same reason. The data reads behind it are cached by the core and cleared when marketers publish (see "Caching" in `docs/architecture.md`), so apps add no caching of their own. When server code writes marketer data, use the facade (`cms.createEntry`) or the core's functions, never SQL: they clear the cache. After restoring a database backup, an admin can call `POST /api/cms/cache/clear`.

## Site layout: header, footer and navigation

Marketers own the whole frame of the site, not only the pages. In the admin, **Pages → Site layout** opens the same visual editor on a special page with one built-in block, **Page content**, where each page renders. Components above it form the header, components below it the footer. It can be moved but not removed, and it only exists in the layout. Nothing shows until the layout is published; without one, pages render bare.

The app wires it once, in `app/(site)/layout.tsx`:

```tsx
<html lang="en">
  <body>
    <cms.Layout>{children}</cms.Layout>
  </body>
</html>
```

Developers supply the header and footer as ordinary components (see `site-header/` and `site-footer/` in the example app). Use `allowIn: { slots: false }` so they can't be dropped inside sections.

### Menus (`f.menu`)

`f.menu({ depth: 3 })` gives marketers a tree editor: add items, add items to an item's dropdown, move them up and down, in and out of dropdowns, up to `depth` levels. The component receives `MenuItem[]`:

```ts
interface MenuItem { id: string; label: string; href: string; newTab?: boolean; children: MenuItem[] }
```

- `href` is `""` for an item that only opens its dropdown. Render it as a `<button>`, not a link.
- The value is cleaned before render: unsafe URLs (`javascript:` and similar) become `#`, and items deeper than `depth` are dropped.
- Interactive menus need state (open dropdowns, Escape, click outside, the mobile toggle). Put that part in its own `"use client"` file in the component folder, as `site-header/nav-menu.tsx` does, and keep `component.tsx` plain.
- A footer can use the same field with `depth: 2`: top-level items are column headings, their dropdown items the links.

## Changing a component after launch: migrations

Marketers' content is stored as JSON: page trees hold component names, props (field keys) and slot names; code collection entries hold field keys. When you rename or reshape one of those, write a **migration** in the same commit, so the stored content changes with the code.

```bash
pnpm ded-cms migration:new rename-cta-to-button
# creates migrations/20261202-221530-rename-cta-to-button.ts and updates migrations/index.ts
```

```ts
// migrations/20261202-221530-rename-cta-to-button.ts
import { defineMigration } from "@bramdenelzen/ded-cms/migrations";

export default defineMigration({
  description: "Rename cta to button, its title prop to label",
  up(m) {
    m.renameComponent("cta", "button");
    m.renameProp("button", "title", "label");
  },
  down(m) {
    m.renameProp("button", "label", "title");
    m.renameComponent("button", "cta");
  },
});
```

| Step | Changes |
| --- | --- |
| `m.renameComponent(from, to)` | Every placed instance, keeping props, slots and position |
| `m.renameProp(component, from, to, { keepOld? })` | A prop of one component. `keepOld` copies instead of moving |
| `m.removeProp(component, prop)` | Deletes a stored prop |
| `m.renameSlot(component, from, to)` | A slot of one component |
| `m.transformProps(component, (props, node) => newProps)` | Anything about a component's props, e.g. one image into a list: `({ ...p, images: p.image ? [p.image] : [] })` |
| `m.transformNodes((node) => node \| null)` | Any node; return `null` to remove it |
| `m.renameField(collection, from, to)` | A field of a code collection, in every entry. Encrypted values are re-encrypted under the new key |
| `m.removeField(collection, key)` | Deletes a code collection field's stored value |
| `m.transformEntries(collection, (data) => newData)` | Anything about a code collection's entries (encrypted values arrive decrypted and are encrypted again) |

Component steps change every page, template and the site layout, draft and published, at any depth. Collection steps only work on collections defined in code: marketer collections belong to marketers and are changed in the admin.

How they run:

- **In the build.** The app's build script is `next build && ded-cms migrate`. `migrate` runs last, so a failed `next build` never leaves migrated data under the old code. All pending migrations (and the core's own table changes) run **in one transaction**: if one throws, nothing changes, the build fails and the old deployment keeps serving.
- **Once per database, in file name order.** Applied migrations are recorded in `cms_content_migrations` with a hash of the file. **Never edit a migration after it ran anywhere**: the next build fails. Add a new one instead.
- **In `next dev`** pending migrations run on the first request, and the dev server logs stored content that the code doesn't know (a rename without a migration).
- **Vercel preview builds skip them** unless `CMS_MIGRATE_PREVIEW=1`: a preview usually shares the production database, and an unmerged branch must not change it. Set the variable when previews get their own database (a Neon branch per preview).
- **Docker**: the image build has no database, so `docker-compose.prod.yml` runs `ded-cms migrate` in a one-off `migrate` service before the app starts.
- **An editor opened before the deploy** keeps working: when it saves, the server applies the migrations it missed to the page before storing it, and tells the marketer to reload.

Rules for migration files:

- Import only from `@bramdenelzen/ded-cms/migrations`, never from your components. A migration must keep working after the component changes again.
- Code that can't handle both shapes for a few seconds (between the migration and the new deployment going live) should use `renameProp(…, { keepOld: true })` and remove the old prop in a later migration.
- Keep `migrations/index.ts` generated (`pnpm ded-cms migration:index` after deleting or renaming a file). The build refuses an index that doesn't match the folder. Old migrations may be deleted once every database has run them.

Other commands: `ded-cms migrate --dry-run` (show what would change, change nothing), `migrate:status`, `migrate:down <id>` (run the last migration's `down`), `migrate:revert <id>` (restore the content the last migration changed, keeping rows edited since). Vercel's Instant Rollback doesn't rebuild, so after rolling back past a migration, run `migrate:down` or `migrate:revert` against the production database and clear the site cache.

Admins see applied migrations, skipped ones and orphaned content under **Content health** in the admin.

## Collections defined in code

For data the site logic depends on (form submissions, redirects), define a collection in `cms.config.ts`:

```ts
defineCollection({
  slug: "contact-messages",
  name: "Contact messages",
  admin: "inbox", // optional, see below
  fields: { email: { type: "text", required: true }, message: { type: "textarea" } },
});
```

Code collections live in Postgres. Write and read them from server code only:

```ts
import { cms } from "@/cms";
await cms.createEntry("contact-messages", { email, message }); // e.g. in a Server Action or route handler
const rows = await cms.find({ collection: "contact-messages", limit: 50 });
```

By default they are hidden from the admin panel. With **`admin: "inbox"`** marketers get a read-only **Inbox** in the sidebar, with an unread count. A site can have as many inboxes as it needs (leads, complaints, bug reports, a bot's log), one per code collection. Core owns the inbox itself: the list (newest first), search, unread markers, mark as unread, and delete (editors and admins). Marketers can't add or edit entries or change the fields: the site writes the data and the schema stays in code. Read state is shared by the whole team.

Configure what an inbox shows with `inbox`:

```ts
import { ContactDetail } from "@/inbox/contact-detail";

defineCollection({
  slug: "contact-messages",
  name: "Contact messages",
  admin: "inbox",
  inbox: {
    title: "name",          // field shown as the title in the list (default: the first field)
    preview: "message",     // one-line preview in the list (default: the first textarea/richText)
    detail: ContactDetail,  // your view of one message (default: every field as plain text)
  },
  fields: { name: { type: "text", required: true }, email: { type: "text" }, message: { type: "textarea" } },
});
```

`detail` renders below the core header (title, date, Mark unread, Delete). It **must be a client component**: put it in a `"use client"` file, otherwise Next.js refuses to pass it to the admin. Build it from the blocks in `@bramdenelzen/ded-cms/inbox` so it matches the admin:

```tsx
"use client";
import { Button, InboxActions, InboxField, InboxFields, type InboxDetailProps } from "@bramdenelzen/ded-cms/inbox";

export function ContactDetail({ entry, fields }: InboxDetailProps) {
  return (
    <>
      <InboxActions>
        <Button variant="primary" asChild>
          <a href={`mailto:${String(entry.data.email ?? "")}`}>Reply</a>
        </Button>
      </InboxActions>
      <InboxFields entry={entry} fields={fields} />
    </>
  );
}

// A bug report: the short fields as text, the stack trace as code.
export function BugReportDetail({ entry, fields }: InboxDetailProps) {
  return (
    <InboxFields entry={entry} fields={fields.filter((f) => f.key !== "stack")}>
      <InboxField label="Stack trace"><pre>{String(entry.data.stack ?? "")}</pre></InboxField>
    </InboxFields>
  );
}
```

- `InboxFields`: label and value rows for the `fields` you pass; add your own `InboxField`s as children.
- `Button`: the admin's button (`variant`: default, primary, ghost, danger; `size`; `icon`). It knows nothing about inboxes: give it an `onClick`, or `asChild` to style your own element, like Radix (`<Button asChild><a href="mailto:…">Reply</a></Button>`). Core adds no Reply button; add one like this where it makes sense.
- `InboxActions`: a row for buttons. `<pre>` inside the detail gets code styling.
- `inboxText(value)`: a stored value as display text.

Entry data comes from strangers (form input). Render it as text; never use `dangerouslySetInnerHTML` or a Markdown renderer that allows HTML on it.

The inbox is the notification: the CMS doesn't send email. If a client wants an email per submission, send it from the app's own route handler or Server Action next to `cms.createEntry` (Resend, SMTP…).

### Encrypted fields

Mark a text, textarea or richText field of a code collection `encrypted: true` for data that shouldn't sit readable in the database, such as bank account numbers:

```ts
fields: {
  name: { type: "text", required: true },
  iban: { type: "text", required: true, encrypted: true },
}
```

Set `CMS_ENCRYPTION_KEY` to 32 random bytes (`openssl rand -base64 32`). The app refuses to start without it once a field is encrypted. Core encrypts the value with AES-256-GCM in `cms.createEntry` and decrypts it on every read, so `cms.find`, the inbox and the detail view get plain text; Postgres, dumps and backups only hold ciphertext.

What it does and doesn't protect, so you can explain it to a client:

- It protects against a leaked database or backup. It does not protect against someone who has the app server (the key is in its environment) or an admin account (the inbox shows the value).
- Encrypted fields can't be searched, filtered or sorted: inbox search and `cms.find` filters skip them. Don't encrypt a field you need to look things up by.
- **Losing the key loses the data.** Store it in a password manager as well as the hosting environment.
- To rotate, move the old key to `CMS_ENCRYPTION_OLD_KEYS` (comma separated) and set a new `CMS_ENCRYPTION_KEY`. New values use the new key; old values stay readable but aren't re-encrypted.
- Turning `encrypted` on only affects new entries; turning it off keeps existing values readable.
- Marketer collections can't use it: the key would be the developer's to manage.

## Reading marketer data in server code

```ts
const settings = await cms.getGlobal<{ siteName?: string }>("site-settings"); // null if it doesn't exist
const posts = await cms.find({ collection: "blog", sort: { field: "date", dir: "desc" }, limit: 3 });
```

Marketers can rename or delete globals and collections, so always handle `null` and missing fields.

Don't read a global to build the header, footer or navigation: those belong in the site layout (see "Site layout"), where marketers edit them visually.

## Custom admin pages

Developers can add their own pages to the admin panel: dashboards, tools, reports, anything a bigger system needs. Core puts them in the sidebar, renders them inside the admin (sidebar, toasts and dialogs stay mounted, navigation is instant) and checks the login and role **on the server before the page's code runs**. What the page shows is up to you: Server Components, your own database, server actions.

Register each page in `cms.config.ts`; no new route files are needed (`cms.AdminPage` serves them):

```ts
admin: {
  pages: [
    {
      path: "orders",               // /admin/orders and everything below it (/admin/orders/123)
      label: "Orders",              // sidebar text
      icon: <ShoppingCart />,       // optional, any React element; default a grid icon
      group: "Shop",                // optional sidebar heading; without one the page sits below Media
      role: "editor",               // lowest role that may open it: viewer | editor | admin (default admin)
      load: () => import("@/admin/orders"), // the page component, as the module's default export
      // layout: "fullscreen",      // no sidebar, like the page editor
      // hidden: true,              // not in the sidebar; works by URL (e.g. a detail page you link to)
    },
  ],
},
```

`load` is a lazy import because the page usually imports `cms` from `src/cms.ts`, which imports `cms.config.ts`. `path` is lowercase segments of letters, digits and dashes. It can't start with a built-in section (`pages`, `collections`, `inbox`, `media`, `users`, `health`, `account`); `defineConfig` throws on that and on duplicates. When two paths match, the longer one wins.

The page component gets `{ user, path, searchParams }`: the logged-in user, the URL segments below the page's own path (`["123"]` for `/admin/orders/123`) and the query string. It may be `async`:

```tsx
// src/admin/orders.tsx (a Server Component)
import { Card, Page, PageHeader, Table, formatDate, type AdminPageProps } from "@bramdenelzen/ded-cms/admin/ui";
import { db } from "@/lib/db";
import { RefundButton } from "./refund-button"; // a "use client" component

export default async function Orders({ user, path, searchParams }: AdminPageProps) {
  const orders = await db.orders.list({ status: searchParams.status });
  return (
    <Page>
      <PageHeader title="Orders" />
      <Card padded={false}>
        <Table>
          <thead><tr><th>Order</th><th>Placed</th><th /></tr></thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}><td>{o.number}</td><td>{formatDate(o.createdAt)}</td><td><RefundButton id={o.id} /></td></tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </Page>
  );
}
```

### Security: what core checks, and what you must check

- **The page**: core reads the session cookie on the server and only loads and renders the page for a user with `role`. Logged out or too low a role, the page's module is never called and the response contains none of its data. The sidebar hides pages the user's role can't open.
- **Server actions and route handlers are public endpoints.** Anyone can call them directly, whatever page they came from, so the page's check does not cover them. Start each one with `await cms.requireUser(role)`: it returns the user, or throws an `HttpError` (401 logged out, 403 role too low).

```ts
"use server";
export async function refund(orderId: string) {
  const user = await cms.requireUser("editor");
  // ...
  revalidatePath("/admin/orders");
}
```

- `cms.getUser()` returns the logged-in admin user or `null`, for server code that behaves differently per user.
- Data you read with `cms.find` goes through the data cache like on the site. Your own data does not: read it as fresh as you need.

### The UI kit (`@bramdenelzen/ded-cms/admin/ui`)

Build pages from the admin's own parts so they blend in. All of them use the `--cms-*` design tokens, so the client's white-label theme and dark mode apply without work.

| Export | What it is | Server Component? |
| --- | --- | --- |
| `Page` | The content column with the admin's width and spacing (`wide` for full width). Wrap every page in it, except `layout: "fullscreen"` | yes |
| `PageHeader` | Title, optional `crumbs` and `actions` | yes |
| `Card` | A surface; `title` and `actions` add a header, `padded={false}` for a table edge to edge | yes |
| `Stack`, `Row`, `Grid` | Column, row (`wrap`), responsive equal columns (`min` width in px); `gap` uses the spacing scale | yes |
| `Stat` | A number with a label and `hint`, for overviews | yes |
| `Table` | A `<table>` in the admin's style; write `thead`/`tbody` yourself | yes |
| `Badge`, `Notice` | Status label and message box; `tone`: neutral, success, warning, danger | yes |
| `Input`, `Textarea`, `Select`, `FormField` | Form controls; `FormField` adds the label, help and error text | yes |
| `Empty`, `Loading` | Empty state and loading text | yes |
| `formatDate(iso)` | Date and time in the reader's locale | yes |
| `Button` | `variant` default/primary/ghost/danger, `size`, `icon`, `asChild` for a link. A `type="submit"` button in a server-action form works in a Server Component; `onClick` needs a client component | partly |
| `AdminLink` | A link to an admin URL (`to="orders/123"`) without reloading the admin | yes |
| `Switch`, `Dialog` | Toggle and modal | client only |
| `useAdmin()` | `{ user, toast, confirm }`. `confirm({ title, message, confirmLabel, danger })` resolves to `true`/`false` in the admin's own dialog | client only |

Never use `window.alert`, `confirm` or `prompt`: use `useAdmin().confirm` and `toast`. Your own CSS (a CSS Module next to the page) should use the same tokens (`var(--cms-color-border)`, `var(--cms-space-4)`; see "Design tokens"), never literal colours.

Only what `admin/ui` exports is public; class names such as `.card` and the admin's other internals can change in any release.

## Project wiring (already done in a new project)

The app only wires the CMS into Next.js. All CMS behaviour lives in `@bramdenelzen/ded-cms`, so a client site picks up fixes and features by bumping the package version; never copy CMS logic into an app. Each file below is a re-export or a one-line call:

| File | Contents |
| --- | --- |
| `next.config.ts` | `export default withDedCms({ ...yourConfig })` from `@bramdenelzen/ded-cms/next-config` |
| `cms.config.ts` | `defineConfig({ components, collections, migrations, admin, siteUrl })`; `admin.pages` lists custom admin pages |
| `migrations/index.ts` | Generated by `ded-cms migration:new`; `cms.config.ts` imports `migrations` from it |
| `package.json` | `"build": "next build && ded-cms migrate"` |
| `src/cms.ts` | `export const cms = createCms(config)` from `@bramdenelzen/ded-cms/server` (server only) |
| `app/api/cms/[...path]/route.ts` | `export const { GET, POST, PATCH, PUT, DELETE } = cms.handlers` |
| `app/(cms)/layout.tsx` | `metadata = adminMetadata(config)` and `<AdminLayout config={config}>` from `@bramdenelzen/ded-cms/admin/layout` |
| `app/(cms)/admin/[[...path]]/page.tsx` | `export default cms.AdminPage` |
| `app/(site)/[[...slug]]/page.tsx` | `export default cms.Page` and `export const generateMetadata = cms.generateMetadata` |
| `app/sitemap.ts` | `export default cms.sitemap` |
| `app/robots.ts` | `export default cms.robots` |
| `app/(site)/layout.tsx` | `<html><body><cms.Layout>{children}</cms.Layout></body></html>` plus the site CSS |
| `app/(preview)/layout.tsx` | Root layout for the editor canvas: imports the site CSS, no header or footer |
| `app/(preview)/cms-preview/page.tsx` | `"use client"` page rendering `<PreviewRoot components={components} />` |

No file needs `export const dynamic`: the core opts CMS routes out of prerendering itself.

The site and the admin use **separate root layouts** (route groups), so site CSS and admin CSS never mix.

### Public API

| Import | Export | Use |
| --- | --- | --- |
| `@bramdenelzen/ded-cms` | `defineConfig`, `defineComponent`, `defineCollection`, `f`, types (`Entry`, `ImageValue`, `LinkValue`…) | Config and component definitions; safe in any environment |
| `@bramdenelzen/ded-cms/render` | `RichText`, `RenderNodes` | Inside components |
| `@bramdenelzen/ded-cms/server` | `createCms(config)` | The server facade, below |
| `@bramdenelzen/ded-cms/server` | `siteOrigin(siteUrl?)` | The site's public origin: `siteUrl`, else the request host |
| `@bramdenelzen/ded-cms/admin/ui` | `Page`, `PageHeader`, `Card`, `Table`, `Button`, `useAdmin`… | The admin's UI kit for custom admin pages (see "Custom admin pages") |
| `@bramdenelzen/ded-cms/admin/layout` | `AdminLayout`, `adminMetadata(config)` | Admin root layout (loads the admin CSS and theme, and keeps the session and sidebar mounted while marketers move between admin pages) |
| `@bramdenelzen/ded-cms/preview` | `PreviewRoot` | Editor canvas; render it from a client page |
| `@bramdenelzen/ded-cms/migrations` | `defineMigration`, types | Migration files (see "Changing a component after launch") |
| `@bramdenelzen/ded-cms/next-config` | `withDedCms(nextConfig)` | Adds `@bramdenelzen/ded-cms` to `transpilePackages`, hides the dev badge in previews and allows Vercel Blob media URLs in `next/image` |

What `createCms(config)` returns:

| Member | Wire it as / use it for |
| --- | --- |
| `handlers` | `{ GET, POST, PATCH, PUT, DELETE }` for the API route |
| `Page`, `generateMetadata` | Default export and `generateMetadata` of the site catch-all |
| `Layout` | Wraps `{children}` in the site's root layout: renders the published site layout |
| `AdminPage` | Default export of the admin catch-all; renders only the view for the URL (the shell lives in `AdminLayout`), including custom admin pages |
| `requireUser(role)`, `getUser()` | The logged-in admin user in server code; `requireUser` throws 401/403. Call it in every server action of a custom admin page |
| `sitemap`, `robots` | Default exports of `app/sitemap.ts` and `app/robots.ts` |
| `renderPage(slug)`, `metadata(slug)` | Lower-level versions of `Page` / `generateMetadata`, for a custom catch-all. `renderPage` returns `null` when nothing lives at the path. |
| `getGlobal(slug)`, `find(query)`, `createEntry(collection, data)` | Reading marketer data and writing to code collections from server code |
| `adminMeta()` | The serializable admin config, for a custom admin mount |

### What stays in the app, and why

- **Your components, `cms.config.ts` and site CSS.** That is the client's own code.
- **The route files above.** Next.js only discovers routes inside the app's `app/` folder, so each needs a file, but each is a re-export.
- **`app/(preview)/cms-preview/page.tsx`.** Components hold render functions, which can't be passed from a Server Component to a Client Component. The client page has to import your `components` itself, so it can't live in the package.
- **The `<html>` and `<body>` of the site layout**, and its CSS import. The header and footer inside it come from the CMS (`cms.Layout`).
- **`not-found.tsx`**: the 404 text is the site's own; it renders inside the CMS header and footer.
- **Route segment config** such as `export const runtime` or `maxDuration`, if you need it: Next reads these as literals from the route file and does not follow re-exports.

## Hosting and environment variables

The same app runs in Docker or on a serverless host such as Vercel. Only environment variables differ:

| Variable | Needed | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | Always | Postgres. On serverless hosts use the pooled connection string (Neon: the `-pooler` host). Also needed in the build: `ded-cms migrate` runs there (it prefers `DATABASE_URL_UNPOOLED` when set). |
| `CMS_MIGRATE_PREVIEW` | Rarely | `1` runs migrations on Vercel preview builds too. Only when previews have their own database. |
| `MEDIA_DIR` | Docker | Folder for uploaded files (default `./uploads`), a volume in Docker. |
| `BLOB_READ_WRITE_TOKEN` | Vercel | When set, media goes to Vercel Blob instead of `MEDIA_DIR`. Vercel sets it when a Blob store is connected to the project. |
| `CMS_MEDIA_STORAGE` | Rarely | `local` or `blob`, to override the choice above (e.g. `local` in development after `vercel env pull`). |
| `CMS_ENCRYPTION_KEY` | With encrypted fields | See "Encrypted fields". Must stay the same for the life of the database. |

On Vercel: create a Neon database and a Blob store from the project's Storage tab (both set their variables), add `CMS_ENCRYPTION_KEY` if needed, and deploy. `output: "standalone"` in `next.config.ts` is for Docker and is harmless on Vercel. Media uploaded on one host does not move with the database: files on disk stay on disk, so copy them to Blob (or re-upload) when moving a site.

On Blob, the admin uploads files straight from the browser to Blob with a one-file token (Vercel functions refuse request bodies over 4.5 MB), and `image.url` is the Blob CDN URL. Components render it the same way.

## White-labeling the admin

```ts
admin: {
  name: "Acme Studio",
  logo: { light: "/brand/logo.svg", dark: "/brand/logo-white.svg" },
  favicon: "/brand/favicon.ico",
  theme: { mode: "dark", brand: "#e11d48", brandForeground: "#ffffff", radius: "4px", font: "Geist" },
  login: { tagline: "Edit the Acme website" },
}
```

### Design tokens

The admin uses only design tokens: CSS variables prefixed `--cms-`. No admin rule or component uses a literal colour, so a theme reaches every screen, including the editor's selection outline and empty slots in the canvas. The prefix keeps them apart from your site's own variables (`--radius`, `--surface`), which share the canvas document with the editor overlay.

| Group | Tokens |
| --- | --- |
| Colour | `--cms-color-brand`, `-brand-foreground`, `-background`, `-surface`, `-surface-muted`, `-border`, `-border-strong`, `-text`, `-text-muted`, `-danger`, `-danger-foreground`, `-success`, `-warning`, `-selection`, `-selection-foreground`, `-switch-thumb`, `-backdrop`, `-shadow` |
| Shape and type | `--cms-radius`, `--cms-font-sans`, `--cms-font-mono`, `--cms-font-size-xs` … `-2xl` |
| Spacing | `--cms-space-1`, `-2`, `-3`, `-4`, `-6`, `-8`, `-12` |
| Derived | `--cms-focus-ring`, `--cms-shadow-sm`, `--cms-shadow-lg` (built from the colour tokens) |

Ways to theme, from simplest:

1. **`mode: "dark"`** switches to the built-in dark set. Use it when the brand's own site is dark. On a dark admin the sidebar and login use `logo.dark` when it is set.
2. **`brand`, `brandForeground`, `radius`, `font`** set the most common tokens.
3. **`colors`** overrides any colour token by name, on top of the light or dark set: `colors: { surface: "#111113", "text-muted": "#8a8a8a" }`.
4. **Your own CSS** may override any `--cms-*` token, for example in a stylesheet imported by `app/(cms)/layout.tsx`. Prefer config: it is typed.

Token names are a public API: they are only renamed in a major version. Check contrast when you change colours.

## Checklist before you finish a component

- [ ] Folder with `component.tsx`, `styles.module.css` and `definition.ts`; no markup or styles in the definition
- [ ] `name` is kebab-case and unique; a renamed component, prop or slot has a migration
- [ ] Every field has a sensible empty state
- [ ] At least one example with realistic content
- [ ] Added to the `components` array
- [ ] No server-only or browser-only code in `render`
- [ ] `pnpm typecheck` passes
