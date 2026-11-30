import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requestHeaders = new Map<string, string>();
vi.mock("next/headers", () => ({ headers: async () => ({ get: (k: string) => requestHeaders.get(k) ?? null }) }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  usePathname: () => "/admin",
  useRouter: () => ({ push() {} }),
}));

import { connection } from "next/server";
import { createCms, siteOrigin } from "../../src/server";
import * as cols from "../../src/server/collections";
import * as pages from "../../src/server/pages";
import { defineCollection, defineComponent, LAYOUT_OUTLET } from "../../src/shared/config";
import { f, type Entry } from "../../src/shared/fields";
import { content, node } from "../helpers/fixtures";

const heading = defineComponent({ name: "heading", fields: { text: f.text() }, render: ({ text }) => <h1>{text}</h1> });
const list = defineComponent({
  name: "post-list",
  fields: { posts: f.collectionQuery({ map: { title: { kind: "text", default: "title" } } }) },
  render: ({ posts }) => (
    <ul>
      {posts.map((p) => (
        <li key={p.id}>{p.fields.title}</li>
      ))}
    </ul>
  ),
});
const nav = defineComponent({
  name: "nav",
  fields: { menu: f.menu() },
  render: ({ menu }) => (
    <nav>
      {menu.map((m) => (
        <a key={m.id} href={m.href}>
          {m.label}
        </a>
      ))}
    </nav>
  ),
});

const config = {
  components: [heading, list, nav],
  collections: [
    defineCollection({ slug: "leads", name: "Leads", admin: "inbox", fields: { email: { type: "text" } } }),
    defineCollection({ slug: "site", name: "Site", kind: "global", fields: { phone: { type: "text" } } }),
  ],
  siteUrl: "https://example.com/",
};

const g = globalThis as { __dedSynced?: unknown };
let cms: ReturnType<typeof createCms>;
beforeEach(() => {
  // Tables are truncated before each test, so code collections must sync again.
  g.__dedSynced = undefined;
  requestHeaders.clear();
  cms = createCms(config);
});

async function blog() {
  await cols.createCollection({
    slug: "posts",
    name: "Posts",
    fields: [
      { key: "title", label: "Title", type: "text" },
      { key: "excerpt", label: "Excerpt", type: "textarea" },
      { key: "cover", label: "Cover", type: "image" },
    ],
  });
  await cols.updateCollection("posts", { basePath: "/blog" });
  const t = await pages.createTemplatePage("posts");
  await pages.updatePage(t.id, { draft: content([node("heading", { text: "{title}" })], { title: "{title} | Blog", image: { id: "i", url: "/default.png" } }) });
  await pages.publishPage(t.id);
  return t;
}

describe("createCms", () => {
  it("renders a published page and null for unknown or unsafe paths", async () => {
    await cols.createCollection({ slug: "posts", name: "Posts" });
    await cols.createEntry("posts", { data: { title: "First" }, publish: true });
    const p = await pages.createPage({
      path: "/news",
      title: "News",
      draft: content([node("heading", { text: "Latest" }), node("post-list", { posts: { collection: "posts" } })]),
    });
    await pages.publishPage(p.id);
    expect(renderToStaticMarkup(await cms.renderPage(["news"]))).toBe("<h1>Latest</h1><ul><li>First</li></ul>");
    expect(renderToStaticMarkup(await cms.renderPage(["NEWS"]))).toContain("Latest");
    expect(await cms.renderPage(["nope"])).toBeNull();
    expect(await cms.renderPage(["..", "admin"])).toBeNull();
    expect(await cms.renderPage(["a b"])).toBeNull();
    expect(connection).toHaveBeenCalled();
  });

  it("renders the home page for an empty slug", async () => {
    const p = await pages.createPage({ path: "/", title: "Home", draft: content([node("heading", { text: "Home" })]) });
    await pages.publishPage(p.id);
    expect(renderToStaticMarkup(await cms.renderPage(undefined))).toBe("<h1>Home</h1>");
    expect(renderToStaticMarkup(await cms.Page({ params: Promise.resolve({}) }))).toBe("<h1>Home</h1>");
  });

  it("Page calls notFound for unknown paths", async () => {
    await expect(cms.Page({ params: Promise.resolve({ slug: ["missing"] }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("renders entries through their template with {tokens}", async () => {
    await blog();
    await cols.createEntry("posts", { data: { title: "Hello" }, publish: true });
    expect(renderToStaticMarkup(await cms.renderPage(["blog", "hello"]))).toBe("<h1>Hello</h1>");
  });

  describe("metadata", () => {
    it("uses page SEO, canonical URLs and noIndex", async () => {
      const p = await pages.createPage({
        path: "/about",
        title: "About",
        draft: content([], { title: "About us", description: "Who we are", image: { id: "i", url: "/team.png" }, noIndex: true }),
      });
      await pages.publishPage(p.id);
      expect(await cms.generateMetadata({ params: Promise.resolve({ slug: ["about"] }) })).toEqual({
        title: "About us",
        description: "Who we are",
        robots: { index: false, follow: false },
        alternates: { canonical: "https://example.com/about" },
        openGraph: {
          title: "About us",
          description: "Who we are",
          url: "https://example.com/about",
          images: [{ url: "https://example.com/team.png" }],
        },
      });
    });

    it("falls back to the page title", async () => {
      const p = await pages.createPage({ path: "/x", title: "Plain" });
      await pages.publishPage(p.id);
      expect(await cms.metadata(["x"])).toMatchObject({ title: "Plain", description: undefined, robots: undefined });
      expect(await cms.metadata(["missing"])).toEqual({});
    });

    it("fills template SEO from the entry and prefers its own image", async () => {
      await blog();
      const cover = { id: "c", url: "/cover.png", alt: "", width: null, height: null };
      await cols.createEntry("posts", { data: { title: "Hello", excerpt: "Short", cover }, publish: true });
      await cols.createEntry("posts", { data: { title: "No cover" }, publish: true });
      const m = await cms.metadata(["blog", "hello"]);
      expect(m).toMatchObject({
        title: "Hello | Blog",
        description: "Short",
        openGraph: { type: "article", publishedTime: expect.any(String), images: [{ url: "https://example.com/cover.png" }] },
      });
      expect((await cms.metadata(["blog", "no-cover"])).openGraph).toMatchObject({ images: [{ url: "https://example.com/default.png" }] });
    });

    it("without siteUrl leaves URLs relative and skips canonical", async () => {
      const p = await pages.createPage({ path: "/x", title: "X", draft: content([], { image: { id: "i", url: "/a.png" } }) });
      await pages.publishPage(p.id);
      const plain = createCms({ ...config, siteUrl: undefined });
      const m = await plain.metadata(["x"]);
      expect(m.alternates).toBeUndefined();
      expect(m.openGraph).toMatchObject({ url: undefined, images: [{ url: "/a.png" }] });
    });
  });

  describe("Layout", () => {
    it("renders only the page without a published layout", async () => {
      expect(renderToStaticMarkup(await cms.Layout({ children: <p>page</p> }))).toBe("<p>page</p>");
      await pages.createLayoutPage();
      expect(renderToStaticMarkup(await cms.Layout({ children: <p>page</p> }))).toBe("<p>page</p>");
    });

    it("renders header and footer around the page, with safe menus", async () => {
      const l = await pages.createLayoutPage();
      await pages.updatePage(l.id, {
        draft: content([
          node("nav", { menu: [{ id: "1", label: "Home", href: "/" }, { id: "2", label: "Bad", href: "javascript:alert(1)" }] }),
          { id: "o", type: LAYOUT_OUTLET, props: {} },
          node("heading", { text: "Footer" }),
        ]),
      });
      await pages.publishPage(l.id);
      expect(renderToStaticMarkup(await cms.Layout({ children: <p>page</p> }))).toBe(
        '<nav><a href="/">Home</a><a href="#">Bad</a></nav><p>page</p><h1>Footer</h1>',
      );
    });
  });

  describe("sitemap and robots", () => {
    it("lists public URLs on the site URL or a given base", async () => {
      const home = await pages.createPage({ path: "/", title: "Home" });
      await pages.publishPage(home.id);
      await blog();
      await cols.createEntry("posts", { data: { title: "Hello" }, publish: true });
      const map = await cms.sitemap();
      expect(map.map((m) => m.url)).toEqual(["https://example.com/", "https://example.com/blog/hello"]);
      expect((await cms.sitemap({ baseUrl: "https://staging.test/" })).map((m) => m.url)[1]).toBe("https://staging.test/blog/hello");
      // Next passes its own props object; a non-string baseUrl is ignored.
      expect((await cms.sitemap({ baseUrl: { id: 1 } as never }))[0].url).toBe("https://example.com/");
    });

    it("robots keeps crawlers out of CMS paths but allows media", async () => {
      expect(await cms.robots()).toEqual({
        rules: { userAgent: "*", allow: ["/", "/api/cms/media/"], disallow: ["/admin", "/api/cms/", "/cms-preview"] },
        sitemap: "https://example.com/sitemap.xml",
      });
    });

    it("siteOrigin uses the request host when there is no siteUrl", async () => {
      expect(await siteOrigin("https://a.test/")).toBe("https://a.test");
      expect(await siteOrigin()).toBe("http://localhost:3000");
      requestHeaders.set("host", "shop.test");
      expect(await siteOrigin()).toBe("https://shop.test");
      requestHeaders.set("x-forwarded-host", "public.test");
      requestHeaders.set("x-forwarded-proto", "http");
      expect(await siteOrigin()).toBe("http://public.test");
    });
  });

  describe("server-side data access", () => {
    it("createEntry writes to code collections and find reads them", async () => {
      const e = await cms.createEntry("leads", { email: "a@b.c", stray: 1 });
      expect(e).toMatchObject({ status: "published", data: { email: "a@b.c" } });
      const found: Entry[] = await cms.find({ collection: "leads" });
      expect(found.map((x) => x.data.email)).toEqual(["a@b.c"]);
    });

    it("getGlobal returns published data or null", async () => {
      expect(await cms.getGlobal("site")).toBeNull();
      expect(await cms.getGlobal("nope")).toBeNull();
      const { entry } = await cols.getGlobalEntry("site", { includeCode: true });
      await cols.createCollection({ slug: "x", name: "X" }); // unrelated
      await import("../../src/server/db").then(({ sql }) =>
        sql()`update cms_entries set published_data = ${sql().json({ phone: "123" })} where id = ${entry.id}`,
      );
      expect(await cms.getGlobal<{ phone: string }>("site")).toEqual({ phone: "123" });
    });

    it("adminMeta is serializable apart from inbox detail components", () => {
      const meta = cms.adminMeta();
      expect(meta.components.map((c) => c.name)).toEqual(["heading", "post-list", "nav"]);
      expect(() => JSON.stringify(meta)).not.toThrow();
    });

    it("exposes route handlers for every method", () => {
      expect(Object.keys(cms.handlers).sort()).toEqual(["DELETE", "GET", "PATCH", "POST", "PUT"]);
    });
  });
});
