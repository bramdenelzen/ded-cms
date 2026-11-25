# ded-cms: instructions for AI agents and developers

ded-cms is a Next.js native CMS. **Developers write React components. Marketers build pages from them in a visual editor, and own all content data**: collections (blog posts, team members…), their schemas, globals (site settings) and pages.

This file is the contract for writing code in a client project that uses `@ded-cms/core`. Read it fully before adding or changing a component.

## Golden rules

1. **Never rename a component `name` or a field key after launch.** Pages store them as JSON. Renaming orphans saved content. Add a new field instead and stop rendering the old one.
2. **Components must be isomorphic.** They render in Server Components (live site) and in a Client Component (editor canvas). Do not use `async` components, `server-only` modules, database calls, `fs`, `cookies()`/`headers()`, or browser-only APIs during render. Hooks are fine only if the file has `"use client"`; prefer plain components.
3. **Every field may be empty.** Marketers can leave optional fields blank and add components before filling them. Render something sensible (or nothing) for `""`, `null` and `[]`.
4. **Do not hardcode marketer data.** Collection schemas belong to marketers. A component that shows collection entries must treat every `entry.data` field as optional and unknown.
5. **Register every component** in the project's component list (`src/components/cms/index.ts` in the example app), or it will not appear in the editor.
6. **Give every component at least one example.** Examples are the previews marketers pick from in the gallery, like Storybook stories. The first example is also used as the initial content when a component is dropped on a page.

## Anatomy of a component

```tsx
import { defineComponent, f } from "@ded-cms/core";
import { RichText } from "@ded-cms/core/render";

export const Quote = defineComponent({
  name: "quote",                 // kebab-case, unique, never changes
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
  render: ({ text, author, photo, tone }) => (
    <figure className={`quote ${tone}`}>
      <blockquote>{text}</blockquote>
      {author && <figcaption>{author}</figcaption>}
      {photo && <img src={photo.url} alt={photo.alt} />}
    </figure>
  ),
});
```

Then add `Quote` to the exported `components` array. Props are fully typed from `fields`: `tone` is `"light" | "dark"`, `photo` is `ImageValue | null`.

## Field types

| Builder | Prop type in `render` | Editor control | Notes |
| --- | --- | --- | --- |
| `f.text()` | `string` | single line | `placeholder`, `default` |
| `f.textarea()` | `string` | multi line | |
| `f.richText()` | `string` (Markdown) | Markdown editor | Render with `<RichText value={...} />`. Raw HTML is not rendered. |
| `f.number()` | `number` | number input | `min`, `max` |
| `f.boolean()` | `boolean` | switch | |
| `f.date()` | `string` (`YYYY-MM-DD`) or `""` | date picker | |
| `f.select({ options })` | union of option values | dropdown | Use `default`. |
| `f.image()` | `ImageValue \| null` | media library picker | `{ id, url, alt, width, height }` |
| `f.link()` | `LinkValue \| null` | label + URL + new tab | `{ href, label, newTab? }` |
| `f.list({ fields })` | `Array<{...}>` | repeatable rows | `itemLabel` names the field used as row title |
| `f.collectionQuery()` | `Entry[]` | collection + filters + sort + limit | Resolved on the server before render. `collection: "blog"` locks it to one collection. |
| `f.entry()` | `Entry \| null` | pick one entry | `collection` locks it. |

All builders accept `label`, `description` (help text) and `required`.

`Entry` is `{ id, collection, slug, url, data, publishedAt }`. `url` is set when the collection has its own pages. `data` follows the marketer's schema, so type it with all-optional fields:

```ts
type Post = { title?: string; excerpt?: string; cover?: ImageValue | null };
(posts as Entry<Post>[]).map((p) => p.data.title ?? "Untitled");
```

Sample `Entry[]` objects can go straight into `examples` so the gallery shows a realistic preview.

## Slots: components inside components

```tsx
export const Section = defineComponent({
  name: "section",
  fields: { background: f.select({ options: [/* … */] }) },
  slots: { content: { label: "Content" } },
  // Optional: restrict what may go in a slot
  // slots: { content: { allow: ["text", "picture"] } },
  render: ({ background, slots }) => <section className={background}>{slots.content}</section>,
});
```

Place `slots.<name>` anywhere in your markup. `allowIn: { root: false }` means "only inside slots", `allowIn: { slots: false }` means "only directly on the page".

## Template pages (collection entries with their own URL)

When a marketer gives a collection a base path such as `/blog`, every entry gets a URL (`/blog/<slug>`) rendered with a template page they design in the editor. In a template, the marketer can switch any text, image, date, number or link field to **Use entry field**. The prop then receives the entry's value. Components need nothing special for this; just make sure the fields an article layout needs exist (see `post-header` in the example app).

## Collections defined in code

For data the site logic depends on (form submissions, redirects), define a collection in `cms.config.ts`:

```ts
defineCollection({
  slug: "contact-messages",
  name: "Contact messages",
  fields: { email: { type: "text", required: true }, message: { type: "textarea" } },
});
```

Code collections live in Postgres but are hidden from the admin panel. Use them from server code only:

```ts
import { cms } from "@/cms";
await cms.createEntry("contact-messages", { email, message }); // e.g. in a Server Action
const rows = await cms.find({ collection: "contact-messages", limit: 50 });
```

## Reading marketer data in server code

```ts
const settings = await cms.getGlobal<{ siteName?: string }>("site-settings"); // null if it doesn't exist
const posts = await cms.find({ collection: "blog", sort: { field: "date", dir: "desc" }, limit: 3 });
```

Marketers can rename or delete globals and collections, so always handle `null` and missing fields.

## Project wiring (already done in a new project)

| File | Purpose |
| --- | --- |
| `cms.config.ts` | `defineConfig({ components, collections, admin })` |
| `src/cms.ts` | `export const cms = createCms(config)` (server only) |
| `app/api/cms/[...path]/route.ts` | `export const { GET, POST, PATCH, PUT, DELETE } = cms.handlers` |
| `app/(cms)/layout.tsx` + `app/(cms)/admin/[[...path]]/page.tsx` | Admin panel with its own root layout and `@ded-cms/core/admin.css` |
| `app/(preview)/cms-preview/…` | Editor canvas and gallery thumbnails. Loads the site CSS, no header or footer. |
| `app/(site)/[[...slug]]/page.tsx` | Renders published pages: `cms.renderPage(slug)` and `cms.metadata(slug)` |

The site and the admin use **separate root layouts**, so site CSS and admin CSS never mix.

## White-labeling the admin

```ts
admin: {
  name: "Acme Studio",
  logo: { light: "/brand/logo.svg" },
  favicon: "/brand/favicon.ico",
  theme: { brand: "#e11d48", brandForeground: "#ffffff", radius: "4px", font: "Geist" },
  login: { tagline: "Edit the Acme website" },
}
```

Only these four tokens are themable, so contrast and layout stay predictable. All admin styles use the CSS variables in `admin.css`.

## Checklist before you finish a component

- [ ] `name` is kebab-case, unique and final
- [ ] Every field has a sensible empty state
- [ ] At least one example with realistic content
- [ ] Added to the `components` array
- [ ] No server-only or browser-only code in `render`
- [ ] `pnpm typecheck` passes
