import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fake = await vi.hoisted(async () => (await import("../helpers/fake-next-cache")).createFakeNextCache());
vi.mock("next/cache", () => fake.module);
vi.mock("next/headers", () => ({ headers: async () => ({ get: () => null }) }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));

import { createCms } from "../../src/server";
import * as cached from "../../src/server/cache";
import * as cols from "../../src/server/collections";
import { sql } from "../../src/server/db";
import { createHandler } from "../../src/server/handler";
import * as media from "../../src/server/media";
import * as pages from "../../src/server/pages";
import { resolveProps } from "../../src/server/resolve";
import { tags } from "../../src/server/tags";
import { defineCollection, defineComponent, LAYOUT_OUTLET, toComponentMeta } from "../../src/shared/config";
import { f, type ImageValue } from "../../src/shared/fields";
import { content, login, node } from "../helpers/fixtures";

/**
 * Images are stored where they are used, but shown live from the media library: editing alt text,
 * replacing the file or deleting it shows everywhere the image is used, on the next view.
 */

const img = (i: ImageValue | null) => (i ? `<img src="${i.url}" alt="${i.alt}"/>` : "");
const hero = defineComponent({
  name: "hero",
  fields: { title: f.text(), image: f.image() },
  render: ({ title, image }) => <header>{image ? <img src={image.url} alt={image.alt} /> : null}{title}</header>,
});
const gallery = defineComponent({
  name: "gallery",
  fields: { items: f.list({ fields: { image: f.image(), caption: f.text() } }) },
  render: ({ items }) => <div>{items.map((it, i) => (it.image ? <img key={i} src={it.image.url} alt={it.image.alt} /> : <i key={i}>none</i>))}</div>,
});
const section = defineComponent({ name: "section", fields: {}, slots: { content: {} }, render: ({ content }) => <section>{content}</section> });
const cards = defineComponent({
  name: "cards",
  fields: { posts: f.collectionQuery({ map: { title: { kind: "text", default: "title" }, cover: { kind: "image", default: "cover" } } }) },
  render: ({ posts }) => <ul>{posts.map((p) => <li key={p.id}>{p.fields.cover ? <img src={p.fields.cover.url} alt={p.fields.cover.alt} /> : "no cover"}</li>)}</ul>,
});
const pick = defineComponent({
  name: "pick",
  fields: { post: f.entry({ map: { cover: { kind: "image", default: "cover" } } }) },
  render: ({ post }) => <aside>{post?.fields.cover ? <img src={post.fields.cover.url} alt={post.fields.cover.alt} /> : "no cover"}</aside>,
});

const settings = defineCollection({ slug: "settings", name: "Settings", kind: "global", fields: { logo: { type: "image" } } });
const config = { components: [hero, gallery, section, cards, pick], collections: [settings] };
const components = new Map(config.components.map((c) => [c.name, toComponentMeta(c)]));

const g = globalThis as { __dedSynced?: unknown };
let cms: ReturnType<typeof createCms>;
let dir: string;

async function view(...slug: string[]) {
  const page = await cms.renderPage(slug);
  if (!page) return null;
  return renderToStaticMarkup(await cms.Layout({ children: page }));
}

async function upload(alt = "Old alt", name = "photo.png") {
  return media.uploadMedia(new File([new Uint8Array(8)], name, { type: "image/png" }), { alt, width: 100, height: 50 });
}
/** What the image field stores when a marketer picks the media item. */
const stored = (m: media.MediaRecord, extra: Partial<ImageValue> = {}): ImageValue => ({ id: m.id, url: m.url, alt: m.alt, width: m.width, height: m.height, ...extra });

async function publishPage(p: string, nodes: ReturnType<typeof node>[], seo = {}) {
  const page = await pages.createPage({ path: p, title: p, draft: content(nodes, seo) });
  return pages.publishPage(page.id);
}

/** Posts with an image field, entry pages at /blog/<slug> showing the cover through a binding. */
async function posts() {
  await cols.createCollection({
    slug: "posts",
    name: "Posts",
    fields: [
      { key: "title", label: "Title", type: "text" },
      { key: "cover", label: "Cover", type: "image" },
    ],
  });
  await cols.updateCollection("posts", { basePath: "/blog" });
  const t = await pages.createTemplatePage("posts");
  await pages.updatePage(t.id, { draft: content([node("hero", { title: { $bind: "title" }, image: { $bind: "cover" } })]) });
  await pages.publishPage(t.id);
}

beforeEach(async () => {
  g.__dedSynced = undefined;
  fake.clear();
  cms = createCms(config);
  dir = await mkdtemp(path.join(tmpdir(), "ded-media-cache-"));
  process.env.MEDIA_DIR = dir;
});
afterEach(async () => {
  cached.testHooks.afterRead = undefined;
  delete process.env.MEDIA_DIR;
  await rm(dir, { recursive: true, force: true });
});

describe("images on the live site follow the media library", () => {
  it("an alt text edit shows everywhere the image is used", async () => {
    const m = await upload();
    await posts();
    const e = await cols.createEntry("posts", { slug: "dog", data: { title: "Dog", cover: stored(m) }, publish: true });
    // Page prop, a list item, nested two slots deep, a collection query, an entry pick, and the layout.
    await publishPage("/", [
      node("hero", { title: "Home", image: stored(m) }),
      node("gallery", { items: [{ image: stored(m), caption: "a" }] }),
      node("section", {}, { content: [node("section", {}, { content: [node("hero", { title: "Deep", image: stored(m) })] })] }),
      node("cards", { posts: { collection: "posts" } }),
      node("pick", { post: { collection: "posts", id: e.id } }),
    ]);
    const l = await pages.createLayoutPage();
    await pages.updatePage(l.id, { draft: content([node("hero", { title: "Logo", image: stored(m) }), { id: "o", type: LAYOUT_OUTLET, props: {} }]) });
    await pages.publishPage(l.id);
    // A code global (set by the app's own code, so written directly here).
    await cms.getGlobal("settings");
    const { entry: cfg } = await cols.getGlobalEntry("settings", { includeCode: true });
    await sql()`update cms_entries set published_data = ${sql().json({ logo: stored(m) } as never)} where id = ${cfg.id}`;
    fake.clear();

    const count = (html: string | null, alt: string) => html?.split(`alt="${alt}"`).length! - 1;
    expect(count(await view(), "Old alt")).toBe(6);
    expect(count(await view("blog", "dog"), "Old alt")).toBe(2); // layout + entry page
    expect((await cms.find({ collection: "posts" }))[0].data.cover).toMatchObject({ alt: "Old alt" });
    expect(await cms.getGlobal("settings")).toMatchObject({ logo: { alt: "Old alt" } });

    await media.updateMedia(m.id, { alt: "New alt" });

    const home = await view();
    expect(count(home, "New alt")).toBe(6);
    expect(home).not.toContain("Old alt");
    expect(count(await view("blog", "dog"), "New alt")).toBe(2);
    expect((await cms.find({ collection: "posts" }))[0].data.cover).toMatchObject({ alt: "New alt" });
    expect(await cms.getGlobal("settings")).toMatchObject({ logo: { alt: "New alt" } });
  });

  it("an edit clears only that media item: pages, queries and other images stay cached", async () => {
    const a = await upload("A");
    const b = await upload("B");
    await posts();
    await cols.createEntry("posts", { slug: "x", data: { title: "X", cover: stored(a) }, publish: true });
    await publishPage("/two", [node("hero", { title: "1", image: stored(a) }), node("hero", { title: "2", image: stored(b) }), node("cards", { posts: { collection: "posts" } })]);
    await view("two");
    fake.reset();
    await view("two");
    expect(fake.misses).toEqual([]); // a repeat view reads nothing, images included

    await media.updateMedia(a.id, { alt: "A2" });
    expect(fake.revalidated).toEqual([tags.media(a.id)]);
    fake.reset();
    const html = await view("two");
    expect(html).toContain('alt="A2"');
    expect(html).toContain('alt="B"');
    // Only the edited item is read again.
    expect(new Set(fake.misses)).toEqual(new Set(["media"]));
    expect(new Set(fake.missKeys.map((k) => k[3]))).toEqual(new Set([JSON.stringify([a.id])]));
  });

  it("saving the same alt text, or a patch without alt, clears nothing", async () => {
    const m = await upload();
    fake.reset();
    await media.updateMedia(m.id, {});
    expect(fake.revalidated).toEqual([]);
  });

  it("replacing the file shows the new file, URL and size everywhere", async () => {
    const m = await upload();
    await posts();
    await cols.createEntry("posts", { slug: "dog", data: { title: "Dog", cover: stored(m) }, publish: true });
    await publishPage("/r", [node("hero", { title: "R", image: stored(m) }), node("cards", { posts: { collection: "posts" } })]);
    expect(await view("r")).toContain(`src="${m.url}"`);

    const r = await media.replaceMediaFile(m.id, new File([new Uint8Array(16)], "photo.webp", { type: "image/webp" }), { width: 300, height: 200 });
    expect(r.url).not.toBe(m.url);
    const html = (await view("r"))!;
    expect(html).not.toContain(m.url);
    expect(html.split(`src="${r.url}"`).length - 1).toBe(2);
    expect(html).toContain('alt="Old alt"'); // alt text is kept
    expect(await view("blog", "dog")).toContain(`src="${r.url}"`);
    expect((await cms.find({ collection: "posts" }))[0].data.cover).toEqual({ id: m.id, url: r.url, alt: "Old alt", width: 300, height: 200 });
  });

  it("a deleted media item shows as no image, not a broken one", async () => {
    const m = await upload();
    await posts();
    await cols.createEntry("posts", { slug: "dog", data: { title: "Dog", cover: stored(m) }, publish: true });
    await publishPage("/d", [node("hero", { title: "D", image: stored(m) }), node("gallery", { items: [{ image: stored(m), caption: "" }] }), node("cards", { posts: { collection: "posts" } })]);
    expect(await view("d")).toContain(m.url);
    await media.deleteMedia(m.id);
    expect(await view("d")).toBe("<header>D</header><div><i>none</i></div><ul><li>no cover</li></ul>");
    expect(await view("blog", "dog")).toBe("<header>Dog</header>");
    expect((await cms.find({ collection: "posts" }))[0].data.cover).toBeNull();
  });

  it("the search image follows a replace and disappears on delete", async () => {
    const m = await upload();
    await publishPage("/s", [], { image: { id: m.id, url: m.url } });
    const og = async () => (await cms.metadata(["s"])).openGraph?.images;
    expect(await og()).toEqual([{ url: m.url }]);
    const r = await media.replaceMediaFile(m.id, new File([new Uint8Array(4)], "new.png", { type: "image/png" }), {});
    expect(await og()).toEqual([{ url: r.url }]);
    await media.deleteMedia(m.id);
    expect(await og()).toBeUndefined();
  });

  it("an entry's own cover in search previews follows a replace", async () => {
    const m = await upload();
    await posts();
    await cols.createEntry("posts", { slug: "dog", data: { title: "Dog", cover: stored(m) }, publish: true });
    expect((await cms.metadata(["blog", "dog"])).openGraph?.images).toEqual([{ url: m.url }]);
    const r = await media.replaceMediaFile(m.id, new File([new Uint8Array(4)], "b.png", { type: "image/png" }), {});
    expect((await cms.metadata(["blog", "dog"])).openGraph?.images).toEqual([{ url: r.url }]);
  });
});

describe("alt text per placement", () => {
  it("alt text typed on the placement wins over the library, and survives library edits", async () => {
    const m = await upload("Library alt");
    await publishPage("/c", [
      node("hero", { title: "own", image: stored(m, { alt: "Context alt", customAlt: true }) }),
      node("hero", { title: "lib", image: stored(m) }),
    ]);
    expect(await view("c")).toContain('<header><img src="' + m.url + '" alt="Context alt"/>own</header><header><img src="' + m.url + '" alt="Library alt"/>lib</header>');
    await media.updateMedia(m.id, { alt: "Library v2" });
    const html = await view("c");
    expect(html).toContain('alt="Context alt"');
    expect(html).toContain('alt="Library v2"');
  });

  it("images saved before overrides existed keep their alt only while the library has none", async () => {
    // Typical older data: uploaded without alt text, alt typed on the page.
    const m = await upload("");
    await publishPage("/old", [node("hero", { title: "x", image: stored(m, { alt: "Typed on the page" }) })]);
    expect(await view("old")).toContain('alt="Typed on the page"');
    await media.updateMedia(m.id, { alt: "Now in the library" });
    expect(await view("old")).toContain('alt="Now in the library"');
  });

  it("a custom alt on an entry field also wins, including through a template binding", async () => {
    const m = await upload("Library alt");
    await posts();
    await cols.createEntry("posts", { slug: "own", data: { title: "Own", cover: stored(m, { alt: "Entry alt", customAlt: true }) }, publish: true });
    expect(await view("blog", "own")).toContain('alt="Entry alt"');
    await media.updateMedia(m.id, { alt: "Changed" });
    expect(await view("blog", "own")).toContain('alt="Entry alt"');
  });
});

describe("image edge cases", () => {
  it("images that aren't from the media library are shown as stored", async () => {
    const external = { id: "", url: "https://cdn.example.com/a.png", alt: "Ext", width: null, height: null };
    await publishPage("/e", [node("hero", { title: "e", image: external })]);
    expect(await view("e")).toContain('<header><img src="https://cdn.example.com/a.png" alt="Ext"/>e</header>');
    expect(fake.options.some((o) => o.keyParts[2] === "media")).toBe(false);
  });

  it("malformed stored values render as no image instead of crashing", async () => {
    await publishPage("/bad", [node("hero", { title: "b", image: { id: "00000000-0000-0000-0000-000000000000" } }), node("hero", { title: "c", image: "nope" })]);
    expect(await view("bad")).toBe("<header>b</header><header>c</header>");
  });

  it("the editor preview shows the library's current alt text and never touches the cache", async () => {
    const m = await upload();
    await posts();
    const e = await cols.createEntry("posts", { slug: "p", data: { title: "P", cover: stored(m) } });
    await media.updateMedia(m.id, { alt: "Fresh" });
    fake.reset();
    const out = await resolveProps(
      [node("hero", { image: stored(m) }), node("hero", { image: { $bind: "cover" } }), node("cards", { posts: { collection: "posts" } })],
      components,
      { draft: true, entry: await cols.findEntryById("posts", e.id, { draft: true }) },
    );
    // hero, bound hero, and the card's entry data plus its mapped field
    expect(JSON.stringify(out).match(/"alt":"Fresh"/g)).toHaveLength(4);
    expect(JSON.stringify(out)).not.toContain("Old alt");
    expect(fake.options).toEqual([]);

    // Same through the preview API.
    const h = createHandler(config, async () => {});
    const { cookie } = await login("viewer");
    const res = await h.POST(
      new Request("http://x/api/cms/resolve", {
        method: "POST",
        headers: { cookie, "x-ded-cms": "1", "content-type": "application/json" },
        body: JSON.stringify({ nodes: [node("hero", { image: { $bind: "cover" } })], entry: { collection: "posts", id: e.id } }),
      }),
    );
    expect(JSON.stringify(await res.json())).toContain('"alt":"Fresh"');
  });

  it("an alt edit that lands while a page is being read is not lost", async () => {
    const m = await upload();
    await publishPage("/race", [node("hero", { title: "r", image: stored(m) })]);
    let once = true;
    cached.testHooks.afterRead = async (name) => {
      if (name !== "media" || !once) return;
      once = false;
      await media.updateMedia(m.id, { alt: "Landed mid-read" });
    };
    await view("race");
    expect(await view("race")).toContain('alt="Landed mid-read"');
  });

  it("editing and replacing through the API clear the image", async () => {
    const m = await upload();
    await publishPage("/via-api", [node("hero", { title: "a", image: stored(m) })]);
    await view("via-api");
    const h = createHandler(config, async () => {});
    const { cookie } = await login("editor");
    const headers = { cookie, "x-ded-cms": "1" };
    await h.PATCH(new Request(`http://x/api/cms/media/${m.id}`, { method: "PATCH", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ alt: "Via API" }) }));
    expect(await view("via-api")).toContain('alt="Via API"');
    const form = new FormData();
    form.set("file", new File([new Uint8Array(3)], "next.png", { type: "image/png" }));
    const r = await (await h.POST(new Request(`http://x/api/cms/media/${m.id}/file`, { method: "POST", headers, body: form }))).json();
    expect(await view("via-api")).toContain(`src="${r.url}"`);
    await h.DELETE(new Request(`http://x/api/cms/media/${m.id}`, { method: "DELETE", headers }));
    expect(await view("via-api")).toBe("<header>a</header>");
  });
});

/** Keeps `img` in use for readers of this file: the expected markup of one image. */
void img;
