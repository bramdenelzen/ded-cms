import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = await vi.hoisted(async () => (await import("../helpers/fake-next-cache")).createFakeNextCache());
vi.mock("next/cache", () => fake.module);
vi.mock("next/headers", () => ({ headers: async () => ({ get: () => null }) }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));

import { createCms } from "../../src/server";
import * as cols from "../../src/server/collections";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as inbox from "../../src/server/inbox";
import * as media from "../../src/server/media";
import * as pages from "../../src/server/pages";
import { defineCollection, defineComponent, LAYOUT_OUTLET } from "../../src/shared/config";
import { f } from "../../src/shared/fields";
import { content, node } from "../helpers/fixtures";

const heading = defineComponent({ name: "heading", fields: { text: f.text() }, render: ({ text }) => <h1>{text}</h1> });
const postList = defineComponent({
  name: "post-list",
  fields: { posts: f.collectionQuery({ map: { title: { kind: "text", default: "title" } } }) },
  render: ({ posts }) => <ul>{posts.map((p) => <li key={p.id}>{p.fields.title}</li>)}</ul>,
});
const featured = defineComponent({
  name: "featured",
  fields: { post: f.entry({ map: { title: { kind: "text", default: "title" } } }) },
  render: ({ post }) => <strong>{post ? post.fields.title : "none"}</strong>,
});
const hero = defineComponent({
  name: "hero",
  fields: { title: f.text(), image: f.image() },
  render: ({ title, image }) => <header>{image ? <img src={image.url} alt={image.alt} /> : null}{title}</header>,
});
const section = defineComponent({
  name: "section",
  fields: {},
  slots: { content: {} },
  render: ({ content }) => <section>{content}</section>,
});

const config = {
  components: [heading, postList, featured, section, hero],
  collections: [defineCollection({ slug: "leads", name: "Leads", admin: "inbox", fields: { email: { type: "text" } } })],
};

const g = globalThis as { __dedSynced?: unknown };
let cms: ReturnType<typeof createCms>;

async function view(...slug: string[]) {
  const page = await cms.renderPage(slug);
  if (!page) return null;
  return renderToStaticMarkup(await cms.Layout({ children: page }));
}

/** A blog with entry pages at /blog/<slug>, a home page that features one post and lists all, and a layout that lists them too. */
async function site() {
  await cols.createCollection({ slug: "posts", name: "Posts" });
  await cols.updateCollection("posts", { basePath: "/blog" });
  const a = await cols.createEntry("posts", { data: { title: "Alpha" }, publish: true });
  const t = await pages.createTemplatePage("posts");
  await pages.updatePage(t.id, { draft: content([node("heading", { text: "{title}" })]) });
  await pages.publishPage(t.id);
  const home = await pages.createPage({
    path: "/",
    title: "Home",
    draft: content([
      node("section", {}, {
        content: [
          node("featured", { post: { collection: "posts", id: a.id } }),
          node("post-list", { posts: { collection: "posts" } }),
        ],
      }),
    ]),
  });
  await pages.publishPage(home.id);
  const about = await pages.createPage({ path: "/about", title: "About", draft: content([node("heading", { text: "About" })]) });
  await pages.publishPage(about.id);
  const layout = await pages.createLayoutPage();
  await pages.updatePage(layout.id, {
    draft: content([
      { id: "o", type: LAYOUT_OUTLET, props: {} },
      node("section", {}, { content: [node("post-list", { posts: { collection: "posts" } })] }),
    ]),
  });
  await pages.publishPage(layout.id);
  return { a, t, home, about, layout };
}

beforeEach(() => {
  g.__dedSynced = undefined;
  fake.clear();
  cms = createCms(config);
});

describe("cache graph", () => {
  it("serves a repeat view from the cache, one entry per component's data", async () => {
    await site();
    fake.reset();
    const first = await view();
    expect(first).toBe(
      "<section><strong>Alpha</strong><ul><li>Alpha</li></ul></section><section><ul><li>Alpha</li></ul></section>",
    );
    // The layout and the home page list the same query, so it is one cache entry (read once).
    expect([...new Set(fake.misses)].sort()).toEqual(["collection", "entry", "layout", "query", "route"]);
    expect(fake.misses.filter((m) => m === "query")).toHaveLength(1);
    fake.reset();
    expect(await view()).toBe(first);
    expect(fake.misses).toEqual([]);
  });

  it("a draft save clears nothing and the live site keeps the published version", async () => {
    const { home, a } = await site();
    await view();
    fake.reset();
    await pages.updatePage(home.id, { draft: content([node("heading", { text: "Draft" })]) });
    await cols.updateEntry(a.id, { data: { title: "Alpha draft" } });
    expect(fake.revalidated).toEqual([]);
    expect(await view()).toContain("<strong>Alpha</strong>");
  });

  it("publishing a nested entry refreshes every component that shows it, but not the page trees", async () => {
    const { a } = await site();
    await view();
    await view("blog", "alpha");
    fake.reset();
    await cols.updateEntry(a.id, { data: { title: "Alpha v2" } });
    await cols.publishEntry(a.id);
    expect(await view()).toBe(
      "<section><strong>Alpha v2</strong><ul><li>Alpha v2</li></ul></section><section><ul><li>Alpha v2</li></ul></section>",
    );
    // The home page and layout trees stay cached: only the data that reads the entry was fetched again.
    expect(fake.misses).not.toContain("layout");
    expect(fake.misses.filter((m) => m === "route")).toEqual([]);
    expect(await view("blog", "alpha")).toContain("<h1>Alpha v2</h1>");
  });

  it("a new published entry shows up in lists and gets its own page; unpublishing removes both", async () => {
    await site();
    await view();
    expect(await view("blog", "beta")).toBeNull();
    const b = await cols.createEntry("posts", { data: { title: "Beta" }, publish: true });
    expect(await view()).toContain("<li>Beta</li>");
    expect(await view("blog", "beta")).toContain("<h1>Beta</h1>");
    await cols.unpublishEntry(b.id);
    expect(await view()).not.toContain("Beta");
    expect(await view("blog", "beta")).toBeNull();
  });

  it("publishing a page clears only that page's route", async () => {
    const { about } = await site();
    await view();
    await view("about");
    fake.reset();
    await pages.updatePage(about.id, { draft: content([node("heading", { text: "About v2" })]) });
    await pages.publishPage(about.id);
    expect(await view("about")).toContain("<h1>About v2</h1>");
    fake.reset();
    await view();
    expect(fake.misses).toEqual([]);
  });

  it("moving a published page frees the old URL and serves the new one", async () => {
    const { about } = await site();
    await view("about");
    expect(await view("team")).toBeNull();
    await pages.updatePage(about.id, { path: "/team" });
    expect(await view("about")).toBeNull();
    expect(await view("team")).toContain("<h1>About</h1>");
  });

  it("a page published over an entry URL wins, and deleting it brings the entry back", async () => {
    await site();
    expect(await view("blog", "alpha")).toContain("<h1>Alpha</h1>");
    const p = await pages.createPage({ path: "/blog/alpha", title: "Override", draft: content([node("heading", { text: "Override" })]) });
    await pages.publishPage(p.id);
    expect(await view("blog", "alpha")).toContain("<h1>Override</h1>");
    await pages.deletePage(p.id);
    expect(await view("blog", "alpha")).toContain("<h1>Alpha</h1>");
  });

  it("changing an entry's slug or the collection's base path moves its page", async () => {
    const { a } = await site();
    expect(await view("blog", "alpha")).toContain("Alpha");
    await cols.updateEntry(a.id, { slug: "first" });
    expect(await view("blog", "alpha")).toBeNull();
    expect(await view("blog", "first")).toContain("<h1>Alpha</h1>");
    await cols.updateCollection("posts", { basePath: "/news" });
    expect(await view("blog", "first")).toBeNull();
    expect(await view("news", "first")).toContain("<h1>Alpha</h1>");
  });

  it("publishing the template re-renders every entry page", async () => {
    const { t } = await site();
    expect(await view("blog", "alpha")).toContain("<h1>Alpha</h1>");
    await pages.updatePage(t.id, { draft: content([node("heading", { text: "Post: {title}" })]) });
    expect(await view("blog", "alpha")).toContain("<h1>Alpha</h1>");
    await pages.publishPage(t.id);
    expect(await view("blog", "alpha")).toContain("<h1>Post: Alpha</h1>");
    await pages.unpublishPage(t.id);
    expect(await view("blog", "alpha")).toBeNull();
  });

  it("publishing the layout re-renders the header and footer on every page", async () => {
    const { layout } = await site();
    expect(await view("about")).toContain("<section><ul>");
    await pages.updatePage(layout.id, { draft: content([node("heading", { text: "Header" }), { id: "o", type: LAYOUT_OUTLET, props: {} }]) });
    await pages.publishPage(layout.id);
    expect(await view("about")).toBe("<h1>Header</h1><h1>About</h1>");
  });

  it("schema changes clear the collection's cached reads", async () => {
    await site();
    await cols.addField("posts", { key: "headline", label: "Headline", type: "text" });
    const before = await view();
    expect(before).toContain("<li>Alpha</li>");
    expect(fake.revalidated).toContain("ded-cms:schema:posts");
  });

  it("a contact form entry only clears its own collection, not the site", async () => {
    await site();
    await view();
    expect(await cms.find({ collection: "leads" })).toEqual([]);
    fake.reset();
    const lead = await cms.createEntry("leads", { email: "a@example.com" });
    expect(fake.revalidated.sort()).toEqual([`ded-cms:collection:leads`, `ded-cms:entry:${lead.id}`]);
    expect((await cms.find({ collection: "leads" })).map((e) => e.data.email)).toEqual(["a@example.com"]);
    fake.reset();
    await view();
    expect(fake.misses).toEqual([]);
    await inbox.deleteInboxEntry("leads", lead.id);
    expect(await cms.find({ collection: "leads" })).toEqual([]);
  });

  it("the sitemap follows publishes", async () => {
    await site();
    const urls = async () => (await cms.sitemap({ baseUrl: "https://x.test" })).map((i) => i.url);
    expect(await urls()).toEqual(["https://x.test/", "https://x.test/about", "https://x.test/blog/alpha"]);
    await cols.createEntry("posts", { data: { title: "Beta" }, publish: true });
    expect(await urls()).toContain("https://x.test/blog/beta");
  });

  it("a change to a child component deep inside sections shows once the page is published", async () => {
    const p = await pages.createPage({
      path: "/nested",
      title: "Nested",
      draft: content([node("section", {}, { content: [node("section", {}, { content: [node("heading", { text: "Child v1" })] })] })]),
    });
    await pages.publishPage(p.id);
    expect(await view("nested")).toBe("<section><section><h1>Child v1</h1></section></section>");
    const changed = content([node("section", {}, { content: [node("section", {}, { content: [node("heading", { text: "Child v2" })] })] })]);
    await pages.updatePage(p.id, { draft: changed });
    expect(await view("nested")).toContain("Child v1");
    await pages.publishPage(p.id);
    expect(await view("nested")).toBe("<section><section><h1>Child v2</h1></section></section>");
  });

  it("an entry picked inside nested sections in the layout follows the entry", async () => {
    const { a, layout } = await site();
    await pages.updatePage(layout.id, {
      draft: content([
        node("section", {}, { content: [node("section", {}, { content: [node("featured", { post: { collection: "posts", id: a.id } })] })] }),
        { id: "o", type: LAYOUT_OUTLET, props: {} },
      ]),
    });
    await pages.publishPage(layout.id);
    expect(await view("about")).toContain("<section><section><strong>Alpha</strong></section></section>");
    await cols.updateEntry(a.id, { data: { title: "Alpha v2" } });
    await cols.publishEntry(a.id);
    expect(await view("about")).toContain("<section><section><strong>Alpha v2</strong></section></section>");
    await cols.unpublishEntry(a.id);
    expect(await view("about")).toContain("<section><section><strong>none</strong></section></section>");
  });

  it("images are stored on the page as they were picked: editing the media item's alt text doesn't change live pages", async () => {
    // Current behaviour, with or without the cache: a page keeps a copy of the image's url and alt.
    process.env.MEDIA_DIR = await mkdtemp(path.join(tmpdir(), "ded-cache-media-"));
    const m = await media.uploadMedia(new File([new Uint8Array(8)], "photo.png", { type: "image/png" }), { alt: "Old alt" });
    const image = { id: m.id, url: m.url, alt: m.alt, width: null, height: null };
    const p = await pages.createPage({ path: "/hero", title: "Hero", draft: content([node("hero", { title: "Hi", image })]) });
    await pages.publishPage(p.id);
    expect(await view("hero")).toContain(`<header><img src="${m.url}" alt="Old alt"/>Hi</header>`);
    await media.updateMedia(m.id, { alt: "New alt" });
    expect(fake.revalidated).not.toContain(expect.stringContaining(m.id));
    fake.clear();
    // Even with an empty cache the page shows the alt text it was published with.
    expect(await view("hero")).toContain('alt="Old alt"');
    delete process.env.MEDIA_DIR;
  });
});
