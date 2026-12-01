import { readFileSync } from "node:fs";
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
import * as inbox from "../../src/server/inbox";
import * as pages from "../../src/server/pages";
import { resolveProps } from "../../src/server/resolve";
import { MAX_TAG_LENGTH, tags } from "../../src/server/tags";
import { defineCollection, defineComponent, LAYOUT_OUTLET, toComponentMeta } from "../../src/shared/config";
import { f } from "../../src/shared/fields";
import { content, login, node } from "../helpers/fixtures";

const heading = defineComponent({ name: "heading", fields: { text: f.text() }, render: ({ text }) => <h1>{text}</h1> });
const links = defineComponent({
  name: "links",
  fields: { posts: f.collectionQuery({ map: { title: { kind: "text", default: "title" } } }) },
  render: ({ posts }) => (
    <ul>
      {posts.map((p) => (
        <li key={p.id}>{p.url ? <a href={p.url}>{p.fields.title}</a> : p.fields.title}</li>
      ))}
    </ul>
  ),
});

const leads = defineCollection({ slug: "leads", name: "Leads", admin: "inbox", fields: { email: { type: "text" } } });
const site = defineCollection({ slug: "site", name: "Site", kind: "global", fields: { phone: { type: "text" } } });
const config = { components: [heading, links], collections: [leads, site] };
const components = new Map([heading, links].map((c) => [c.name, toComponentMeta(c)]));

const g = globalThis as { __dedSynced?: unknown };
let cms: ReturnType<typeof createCms>;

async function view(...slug: string[]) {
  const page = await cms.renderPage(slug);
  if (!page) return null;
  return renderToStaticMarkup(await cms.Layout({ children: page }));
}

async function publishPage(path: string, nodes = [node("heading", { text: path })], seo = {}) {
  const p = await pages.createPage({ path, title: path, draft: content(nodes, seo) });
  return pages.publishPage(p.id);
}

/** A collection with entry pages at basePath/<slug> and a list page at /list. */
async function blog(slug = "posts", basePath = "/blog") {
  await cols.createCollection({ slug, name: slug });
  await cols.updateCollection(slug, { basePath });
  const t = await pages.createTemplatePage(slug);
  await pages.updatePage(t.id, { draft: content([node("heading", { text: "{title}" })]) });
  await pages.publishPage(t.id);
  return t;
}

beforeEach(() => {
  g.__dedSynced = undefined;
  fake.clear();
  cms = createCms(config);
});
afterEach(() => {
  cached.testHooks.afterRead = undefined;
});

describe("cache edge cases", () => {
  it("a publish that lands while a page is being read is not lost", async () => {
    await blog();
    const a = await cols.createEntry("posts", { data: { title: "Old" }, publish: true });
    await publishPage("/list", [node("links", { posts: { collection: "posts" } })]);
    // The list query reads "Old", then the publish lands before the result is stored.
    let once = true;
    cached.testHooks.afterRead = async (name) => {
      if (name !== "query" || !once) return;
      once = false;
      await cols.updateEntry(a.id, { data: { title: "New" } });
      await cols.publishEntry(a.id);
    };
    // The read saw the write land, so it is not stored and is read again directly.
    expect(await view("list")).toContain("New");
    // Without the guard the old list would now be cached until the next publish.
    expect(await view("list")).toContain("New");
  });

  it("globals follow publish, not draft saves", async () => {
    expect(await cms.getGlobal("site")).toBeNull();
    const { entry } = await cols.getGlobalEntry("site", { includeCode: true });
    // Code globals are edited through the core functions; publish goes through the same path as marketer data.
    await sql()`update cms_entries set data = ${sql().json({ phone: "123" })} where id = ${entry.id}`;
    await sql()`update cms_entries set published_data = data where id = ${entry.id}`;
    await cms.createEntry("leads", { email: "x@y.z" }); // unrelated: must not refresh the global
    expect(await cms.getGlobal("site")).toBeNull();
    await cols.createCollection({ slug: "settings", name: "Settings", kind: "global", fields: [{ key: "phone", label: "Phone", type: "text" }] });
    const s = (await cols.getGlobalEntry("settings")).entry;
    expect(await cms.getGlobal("settings")).toBeNull();
    await cols.updateEntry(s.id, { data: { phone: "555" } });
    expect(await cms.getGlobal("settings")).toBeNull();
    await cols.publishEntry(s.id);
    expect(await cms.getGlobal("settings")).toEqual({ phone: "555" });
  });

  it("a page that queries a collection before it exists shows its entries once it does", async () => {
    await publishPage("/early", [node("links", { posts: { collection: "later" } })]);
    expect(await view("early")).toBe("<ul></ul>");
    await cols.createCollection({ slug: "later", name: "Later" });
    await cols.createEntry("later", { data: { title: "Arrived" }, publish: true });
    expect(await view("early")).toBe("<ul><li>Arrived</li></ul>");
  });

  it("entry links in lists follow the template, the base path and the entry slug", async () => {
    const t = await blog();
    const a = await cols.createEntry("posts", { data: { title: "A" }, publish: true });
    await publishPage("/list", [node("links", { posts: { collection: "posts" } })]);
    expect(await view("list")).toBe('<ul><li><a href="/blog/a">A</a></li></ul>');
    await pages.unpublishPage(t.id);
    expect(await view("list")).toBe("<ul><li>A</li></ul>");
    await pages.publishPage(t.id);
    await cols.updateCollection("posts", { basePath: "/news" });
    expect(await view("list")).toBe('<ul><li><a href="/news/a">A</a></li></ul>');
    await cols.updateEntry(a.id, { slug: "renamed" });
    expect(await view("list")).toBe('<ul><li><a href="/news/renamed">A</a></li></ul>');
    expect(await view("news", "renamed")).toContain("<h1>A</h1>");
    expect(await view("news", "a")).toBeNull();
  });

  it("an unpublished entry's slug change goes live with its publish", async () => {
    await blog();
    const e = await cols.createEntry("posts", { data: { title: "Draft" } });
    expect(fake.revalidated).not.toContain(tags.entry(e.id));
    await cols.updateEntry(e.id, { slug: "later" });
    expect(await view("blog", "later")).toBeNull();
    await cols.publishEntry(e.id);
    expect(await view("blog", "later")).toContain("<h1>Draft</h1>");
  });

  it("changing the title field updates entry page titles", async () => {
    await cols.createCollection({
      slug: "posts",
      name: "Posts",
      fields: [
        { key: "title", label: "Title", type: "text" },
        { key: "name", label: "Name", type: "text" },
      ],
    });
    await cols.updateCollection("posts", { basePath: "/blog" });
    const t = await pages.createTemplatePage("posts");
    await pages.publishPage(t.id);
    await cols.createEntry("posts", { slug: "x", data: { title: "By title", name: "By name" }, publish: true });
    expect((await cms.metadata(["blog", "x"])).title).toBe("By title");
    await cols.updateCollection("posts", { titleField: "name" });
    expect((await cms.metadata(["blog", "x"])).title).toBe("By name");
  });

  it("deleting a published entry removes it from lists and its page", async () => {
    await blog();
    const e = await cols.createEntry("posts", { data: { title: "Gone soon" }, publish: true });
    await publishPage("/list", [node("links", { posts: { collection: "posts" } })]);
    expect(await view("list")).toContain("Gone soon");
    expect(await view("blog", "gone-soon")).toContain("Gone soon");
    await cols.deleteEntry(e.id);
    expect(await view("list")).toBe("<ul></ul>");
    expect(await view("blog", "gone-soon")).toBeNull();
  });

  it("deleting a published template takes every entry page down", async () => {
    const t = await blog();
    await cols.createEntry("posts", { data: { title: "A" }, publish: true });
    expect(await view("blog", "a")).toContain("<h1>A</h1>");
    await pages.deletePage(t.id);
    expect(await view("blog", "a")).toBeNull();
  });

  it("unpublishing or deleting the layout leaves pages without it", async () => {
    await publishPage("/p");
    const l = await pages.createLayoutPage();
    await pages.updatePage(l.id, { draft: content([node("heading", { text: "Top" }), { id: "o", type: LAYOUT_OUTLET, props: {} }]) });
    await pages.publishPage(l.id);
    expect(await view("p")).toBe("<h1>Top</h1><h1>/p</h1>");
    await pages.unpublishPage(l.id);
    expect(await view("p")).toBe("<h1>/p</h1>");
    await pages.publishPage(l.id);
    expect(await view("p")).toBe("<h1>Top</h1><h1>/p</h1>");
    await pages.deletePage(l.id);
    expect(await view("p")).toBe("<h1>/p</h1>");
  });

  it("publishing a page with 'hide from search engines' drops it from the sitemap", async () => {
    const p = await pages.createPage({ path: "/hidden", title: "Hidden" });
    await pages.publishPage(p.id);
    const urls = async () => (await cms.sitemap({ baseUrl: "https://x.test" })).map((i) => i.url);
    expect(await urls()).toEqual(["https://x.test/hidden"]);
    await pages.updatePage(p.id, { draft: content([], { noIndex: true }) });
    expect(await urls()).toEqual(["https://x.test/hidden"]);
    await pages.publishPage(p.id);
    expect(await urls()).toEqual([]);
  });

  it("very long paths still get a tag Next.js accepts, and still clear", async () => {
    const path = "/" + Array.from({ length: 30 }, (_, i) => `segment-${i}`).join("/");
    expect(path.length).toBeGreaterThan(256);
    const p = await pages.createPage({ path, title: "Deep", draft: content([node("heading", { text: "v1" })]) });
    await pages.publishPage(p.id);
    const slug = path.slice(1).split("/");
    expect(await view(...slug)).toContain("v1");
    for (const o of fake.options) for (const t of o.tags) expect(t.length).toBeLessThanOrEqual(MAX_TAG_LENGTH);
    await pages.updatePage(p.id, { draft: content([node("heading", { text: "v2" })]) });
    await pages.publishPage(p.id);
    expect(await view(...slug)).toContain("v2");
    // Two long paths that share their first 200 characters still get different tags.
    expect(tags.path(path + "-a")).not.toBe(tags.path(path + "-b"));
  });

  it("nested base paths keep their entries apart", async () => {
    await blog("posts", "/blog");
    await blog("tech", "/blog/tech");
    await cols.createEntry("posts", { data: { title: "Tech" }, publish: true }); // lives at /blog/tech
    const deep = await cols.createEntry("tech", { data: { title: "Rust" }, publish: true }); // /blog/tech/rust
    expect(await view("blog", "tech")).toContain("<h1>Tech</h1>");
    expect(await view("blog", "tech", "rust")).toContain("<h1>Rust</h1>");
    await cols.unpublishEntry(deep.id);
    expect(await view("blog", "tech", "rust")).toBeNull();
    expect(await view("blog", "tech")).toContain("<h1>Tech</h1>");
  });

  it("a write to one collection leaves a similarly named collection cached", async () => {
    await cols.createCollection({ slug: "post", name: "Post" });
    await cols.createCollection({ slug: "posts", name: "Posts" });
    await publishPage("/two", [node("links", { posts: { collection: "posts" } })]);
    await view("two");
    fake.reset();
    await cols.createEntry("post", { data: { title: "Other" }, publish: true });
    expect(await view("two")).toBe("<ul></ul>");
    expect(fake.misses).toEqual([]);
  });

  it("an unpublished new entry doesn't clear anything", async () => {
    await blog();
    await publishPage("/list", [node("links", { posts: { collection: "posts" } })]);
    await view("list");
    fake.reset();
    await cols.createEntry("posts", { data: { title: "Draft only" } });
    expect(fake.revalidated).toEqual([]);
    expect(await view("list")).toBe("<ul></ul>");
  });

  it("separate queries on one collection are separate entries, and a publish clears them all", async () => {
    await cols.createCollection({ slug: "posts", name: "Posts" });
    await cols.createEntry("posts", { data: { title: "B" }, publish: true });
    const asc = { collection: "posts", sort: { field: "title", dir: "asc" as const } };
    const one = { collection: "posts", limit: 1 };
    expect((await cms.find(asc)).map((e) => e.data.title)).toEqual(["B"]);
    expect((await cms.find(one)).map((e) => e.data.title)).toEqual(["B"]);
    await cols.createEntry("posts", { data: { title: "A" }, publish: true });
    expect((await cms.find(asc)).map((e) => e.data.title)).toEqual(["A", "B"]);
    expect((await cms.find(one)).map((e) => e.data.title)).toEqual(["A"]);
  });

  it("cached data is the same as a direct read (it survives the JSON round trip)", async () => {
    await blog();
    await cols.createEntry("posts", { data: { title: "A", n: 1 }, publish: true });
    await publishPage("/", [node("links", { posts: { collection: "posts" } })]);
    for (let i = 0; i < 2; i++) {
      // First a miss (value straight from fn), then a hit (value from JSON): both must match the database.
      expect(await cached.route("/")).toEqual(JSON.parse(JSON.stringify(await pages.routePath("/"))));
      expect(await cached.route("/blog/a")).toEqual(JSON.parse(JSON.stringify(await pages.routePath("/blog/a"))));
      expect(await cached.queryEntries({ collection: "posts" })).toEqual(await cols.queryEntries({ collection: "posts" }));
      expect(await cached.getCollection("posts")).toEqual(await cols.getCollection("posts"));
    }
  });

  it("drafts and the editor preview never read or fill the cache", async () => {
    await blog();
    const e = await cols.createEntry("posts", { data: { title: "Draft title" } });
    const nodes = [node("links", { posts: { collection: "posts" } })];
    const out = await resolveProps(nodes, components, { draft: true, entry: await cols.findEntryById("posts", e.id, { draft: true }) });
    expect(JSON.stringify(out)).toContain("Draft title");
    expect(fake.options).toEqual([]);
    expect(fake.size()).toBe(0);
  });

  it("a new deploy with changed code collections doesn't reuse cached reads", async () => {
    await cms.find({ collection: "leads" });
    const first = fake.options.at(-1)!.keyParts[1];
    const next = createCms({ ...config, collections: [defineCollection({ ...leads, fields: { email: { type: "text" }, phone: { type: "text" } } }), site] });
    await next.find({ collection: "leads" });
    expect(fake.options.at(-1)!.keyParts[1]).not.toBe(first);
    createCms(config);
    await cms.find({ collection: "leads" });
    expect(fake.options.at(-1)!.keyParts[1]).toBe(first);
  });

  it("cached data never expires by time, only when its tags are revalidated", async () => {
    await blog();
    await cols.createEntry("posts", { data: { title: "A" }, publish: true });
    await publishPage("/list", [node("links", { posts: { collection: "posts" } })]);
    fake.reset();
    await view("list");
    await view("blog", "a");
    await cms.sitemap({ baseUrl: "https://x.test" });
    await cms.getGlobal("site");
    expect(fake.options.length).toBeGreaterThan(4);
    for (const o of fake.options) expect(o.revalidate, o.keyParts[2]).toBe(false);
  });

  it("a deleted collection is gone from cached schema reads", async () => {
    await cols.createCollection({ slug: "temp", name: "Temp" });
    expect((await cached.getCollection("temp"))?.slug).toBe("temp");
    await cols.deleteCollection("temp");
    expect(await cached.getCollection("temp")).toBeNull();
  });

  it("deleting a form submission removes it from cms.find", async () => {
    const e = await cms.createEntry("leads", { email: "a@b.c" });
    expect((await cms.find({ collection: "leads" })).map((x) => x.id)).toEqual([e.id]);
    await inbox.deleteInboxEntry("leads", e.id);
    expect(await cms.find({ collection: "leads" })).toEqual([]);
  });

  it("raw SQL writes bypass clearing; the admin's clear-cache call fixes that", async () => {
    await publishPage("/raw", [node("heading", { text: "Before" })]);
    expect(await view("raw")).toContain("Before");
    await sql()`update cms_pages set published = ${sql().json(content([node("heading", { text: "After" })]) as any)} where path = '/raw'`;
    expect(await view("raw")).toContain("Before");
    const h = createHandler(config, async () => {});
    const { cookie } = await login("admin");
    const res = await h.POST(new Request("http://x/api/cms/cache/clear", { method: "POST", headers: { cookie, "x-ded-cms": "1" } }));
    expect(res.status).toBe(200);
    expect(fake.revalidated).toContain(tags.all());
    expect(await view("raw")).toContain("After");
  });
});

/* ---------- Every write route is accounted for ---------- */

/**
 * Each mutating API route either clears the cache (in the core function it calls) or is listed
 * here as one that changes nothing on the live site. A new route fails this test until it is added,
 * so nobody can add a write that forgets the cache.
 */
const ROUTES: Record<string, "clears" | "never" | "when live"> = {
  "POST auth/setup": "never",
  "POST auth/login": "never",
  "POST auth/logout": "never",
  "POST users": "never",
  "PATCH users/:id": "never",
  "DELETE users/:id": "never",
  "PATCH me": "never",
  "POST collections": "clears",
  "PATCH collections/:slug": "clears",
  "DELETE collections/:slug": "clears",
  "POST collections/:slug/fields": "clears",
  "PUT collections/:slug/fields": "clears",
  "PATCH collections/:slug/fields/:key": "clears",
  "DELETE collections/:slug/fields/:key": "clears",
  "POST collections/:slug/template": "never", // a new template is a draft
  "POST collections/:slug/entries": "when live", // only with publish: true
  "PATCH entries/:id": "when live", // only a published entry's slug
  "POST entries/:id/publish": "clears",
  "POST entries/:id/unpublish": "clears",
  "DELETE entries/:id": "clears",
  "POST pages": "never", // a new page is a draft
  "POST pages/layout": "never",
  "PATCH pages/:id": "when live", // only a published page's path
  "POST pages/:id/publish": "clears",
  "POST pages/:id/unpublish": "clears",
  "POST pages/:id/revert": "never", // the draft goes back to the published version
  "DELETE pages/:id": "when live",
  "POST cache/clear": "clears",
  "POST resolve": "never", // draft preview
  "POST inbox/:slug/:id/read": "never",
  "POST inbox/:slug/:id/unread": "never",
  "DELETE inbox/:slug/:id": "clears",
  "POST media/uploads": "never", // only hands out an upload path and token
  "POST media": "never", // a new file isn't on any page yet
  "PATCH media/:id": "clears", // images are shown live from the library
  "POST media/:id/file": "clears",
  "DELETE media/:id": "clears",
};

describe("write routes", () => {
  it("every mutating API route is classified", () => {
    const src = readFileSync(new URL("../../src/server/handler.ts", import.meta.url), "utf8");
    const found = [...src.matchAll(/\[\s*"(POST|PATCH|PUT|DELETE)",\s*"([^"]+)"/g)].map((m) => `${m[1]} ${m[2]}`);
    expect(found.length).toBeGreaterThan(20);
    expect(found.filter((r) => !(r in ROUTES))).toEqual([]);
    expect(Object.keys(ROUTES).filter((r) => !found.includes(r))).toEqual([]);
  });

  it("the routes that clear do so through HTTP, and draft routes don't", async () => {
    const h = createHandler(config, async () => {});
    const { cookie } = await login("admin");
    const call = async (method: string, p: string, body?: unknown) => {
      const res = await (h as Record<string, (r: Request) => Promise<Response>>)[method](
        new Request(`http://x/api/cms/${p}`, {
          method,
          headers: { cookie, "x-ded-cms": "1", "content-type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      );
      expect(res.status, `${method} ${p}`).toBeLessThan(300);
      return res.json();
    };
    const cleared = async (fn: () => Promise<unknown>) => {
      fake.reset();
      await fn();
      return [...fake.revalidated];
    };

    expect(await cleared(() => call("POST", "collections", { slug: "posts", name: "Posts" }))).toContain(tags.schema("posts"));
    expect(await cleared(() => call("PATCH", "collections/posts", { basePath: "/blog" }))).toContain(tags.base("/blog"));
    expect(await cleared(() => call("POST", "collections/posts/fields", { key: "body", label: "Body", type: "text" }))).toContain(tags.schema("posts"));
    const template = await call("POST", "collections/posts/template");
    expect(await cleared(() => call("PATCH", `pages/${template.id}`, { draft: content([node("heading", { text: "{title}" })]) }))).toEqual([]);
    expect(await cleared(() => call("POST", `pages/${template.id}/publish`))).toContain(tags.base("/blog"));
    let entry: { id: string } = { id: "" };
    expect(await cleared(async () => (entry = await call("POST", "collections/posts/entries", { data: { title: "D" } })))).toEqual([]);
    expect(await cleared(() => call("PATCH", `entries/${entry.id}`, { data: { title: "D2" } }))).toEqual([]);
    expect(await cleared(() => call("POST", `entries/${entry.id}/publish`))).toEqual(
      expect.arrayContaining([tags.entry(entry.id), tags.collection("posts"), tags.base("/blog"), tags.sitemap()]),
    );
    expect(await cleared(() => call("PATCH", `entries/${entry.id}`, { slug: "moved" }))).toContain(tags.base("/blog"));
    expect(await cleared(() => call("POST", `entries/${entry.id}/unpublish`))).toContain(tags.entry(entry.id));
    expect(await cleared(() => call("DELETE", `entries/${entry.id}`))).toContain(tags.entry(entry.id));

    const page = await call("POST", "pages", { path: "/p", title: "P" });
    expect(await cleared(() => call("PATCH", `pages/${page.id}`, { path: "/q" }))).toEqual([]); // not live yet
    expect(await cleared(() => call("POST", `pages/${page.id}/publish`))).toContain(tags.path("/q"));
    expect(await cleared(() => call("PATCH", `pages/${page.id}`, { draft: content([]) }))).toEqual([]);
    expect(await cleared(() => call("PATCH", `pages/${page.id}`, { path: "/r" }))).toEqual(expect.arrayContaining([tags.path("/q"), tags.path("/r")]));
    expect(await cleared(() => call("POST", `pages/${page.id}/revert`))).toEqual([]);
    expect(await cleared(() => call("POST", `pages/${page.id}/unpublish`))).toContain(tags.path("/r"));
    expect(await cleared(() => call("DELETE", `pages/${page.id}`))).toEqual([]); // was not live
    expect(await cleared(() => call("POST", "resolve", { nodes: [] }))).toEqual([]);
  });
});
