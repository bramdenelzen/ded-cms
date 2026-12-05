import { describe, expect, it } from "vitest";
import * as cols from "../../src/server/collections";
import * as pages from "../../src/server/pages";
import { LAYOUT_OUTLET } from "../../src/shared/config";
import { content, node } from "../helpers/fixtures";

describe("normalizePath", () => {
  it.each([
    ["", "/"],
    ["/", "/"],
    ["about", "/about"],
    ["/About/", "/about"],
    ["  /a/b-c/1  ", "/a/b-c/1"],
    ["/a///", "/a"],
  ])("%j -> %j", (input, expected) => {
    expect(pages.normalizePath(input)).toBe(expected);
  });

  it.each(["/a b", "/a_b", "/a//b", "/ä", "/a?x=1", "/../etc", "/a.html", "/_next/static"])("rejects %j", (input) => {
    expect(() => pages.normalizePath(input)).toThrow(/Path may only contain/);
  });

  it.each(["/admin", "/admin/x", "/api", "/api/cms", "/cms-preview"])("reserves %j", (input) => {
    expect(() => pages.normalizePath(input)).toThrow(/reserved/);
  });

  it("allows paths that only start like a reserved one", () => {
    expect(pages.normalizePath("/administration")).toBe("/administration");
    expect(pages.normalizePath("/apis")).toBe("/apis");
  });

  it("requires a string", () => {
    expect(() => pages.normalizePath(undefined)).toThrow(/Path is required/);
  });
});

describe("pages", () => {
  it("creates, reads and lists pages", async () => {
    const p = await pages.createPage({ path: "About", title: "  About us " });
    expect(p).toMatchObject({
      path: "/about",
      title: "About us",
      templateFor: null,
      isLayout: false,
      draft: { nodes: [], seo: {} },
      published: null,
      status: "draft",
    });
    expect(await pages.getPage(p.id)).toEqual(p);
    await pages.createPage({ path: "/", title: "Home" });
    expect((await pages.listPages()).map((x) => x.path)).toEqual(["/", "/about"]);
  });

  it("validates title, duplicate path and content", async () => {
    await expect(pages.createPage({ path: "/x", title: " " })).rejects.toMatchObject({ status: 400 });
    await pages.createPage({ path: "/x", title: "X" });
    await expect(pages.createPage({ path: "/X/", title: "X2" })).rejects.toMatchObject({ status: 409 });
    await expect(pages.createPage({ path: "/y", title: "Y", draft: { nodes: "no" } as never })).rejects.toMatchObject({ status: 400 });
    await expect(
      pages.createPage({ path: "/y", title: "Y", draft: { nodes: [{ id: 1, type: "a", props: {} }] } as never }),
    ).rejects.toMatchObject({ status: 400, message: "Invalid node in page content" });
    await expect(
      pages.createPage({ path: "/y", title: "Y", draft: content([node("a", {}, { s: [{ id: "x", type: "b" } as never] })]) }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("fills missing seo", async () => {
    const p = await pages.createPage({ path: "/x", title: "X", draft: { nodes: [] } as never });
    expect(p.draft.seo).toEqual({});
  });

  it("getPage 404s on bad and unknown ids", async () => {
    await expect(pages.getPage("x")).rejects.toMatchObject({ status: 404 });
    await expect(pages.getPage("00000000-0000-0000-0000-000000000000")).rejects.toMatchObject({ status: 404 });
  });

  it("updates path, title and draft; keeps what is not sent", async () => {
    const p = await pages.createPage({ path: "/x", title: "X" });
    const u = await pages.updatePage(p.id, { path: "/y", draft: content([node("hero")]) });
    expect(u).toMatchObject({ path: "/y", title: "X", draft: { nodes: [{ type: "hero" }] } });
    expect((await pages.updatePage(p.id, { title: "" })).title).toBe("X");
    await pages.createPage({ path: "/taken", title: "T" });
    await expect(pages.updatePage(p.id, { path: "/taken" })).rejects.toMatchObject({ status: 409 });
  });

  it("publishes, tracks changes, reverts and unpublishes", async () => {
    const p = await pages.createPage({ path: "/x", title: "X", draft: content([node("hero", { t: 1 })]) });
    await expect(pages.revertPage(p.id)).rejects.toMatchObject({ status: 400 });
    const pub = await pages.publishPage(p.id);
    const { v, ...stored } = pub.draft;
    expect(v).toBe(0); // the content version, for the editor; not stored
    expect(pub).toMatchObject({ status: "published", published: stored, publishedAt: expect.any(String) });
    const changed = await pages.updatePage(p.id, { draft: content([node("hero", { t: 2 })]) });
    expect(changed.status).toBe("changed");
    expect(changed.published!.nodes[0].props).toEqual({ t: 1 });
    const reverted = await pages.revertPage(p.id);
    expect(reverted).toMatchObject({ status: "published" });
    expect(reverted.draft.nodes[0].props).toEqual({ t: 1 });
    const un = await pages.unpublishPage(p.id);
    expect(un).toMatchObject({ status: "draft", published: null, publishedAt: null });
  });

  it("deletes pages", async () => {
    const p = await pages.createPage({ path: "/x", title: "X" });
    await pages.deletePage(p.id);
    await expect(pages.getPage(p.id)).rejects.toMatchObject({ status: 404 });
    await expect(pages.deletePage(p.id)).rejects.toMatchObject({ status: 404 });
  });

  it("refuses the layout outlet on normal pages", async () => {
    await expect(pages.createPage({ path: "/x", title: "X", draft: content([node(LAYOUT_OUTLET)]) })).rejects.toMatchObject({ status: 400 });
    const p = await pages.createPage({ path: "/x", title: "X" });
    await expect(pages.updatePage(p.id, { draft: content([node(LAYOUT_OUTLET)]) })).rejects.toMatchObject({ status: 400 });
  });
});

describe("template pages", () => {
  it("one per collection, named after it, without a path", async () => {
    await cols.createCollection({ slug: "posts", name: "Posts" });
    const t = await pages.createTemplatePage("posts");
    expect(t).toMatchObject({ path: null, title: "Posts template", templateForSlug: "posts" });
    expect((await pages.createTemplatePage("posts")).id).toBe(t.id);
    expect((await cols.getCollection("posts")).templatePageId).toBe(t.id);
    // A template has no path, so a path patch is ignored.
    expect((await pages.updatePage(t.id, { path: "/x" })).path).toBeNull();
  });

  it("not for globals or unknown collections", async () => {
    await cols.createCollection({ slug: "settings", name: "Settings", kind: "global" });
    await expect(pages.createTemplatePage("settings")).rejects.toMatchObject({ status: 400 });
    await expect(pages.createTemplatePage("nope")).rejects.toMatchObject({ status: 404 });
  });
});

describe("site layout", () => {
  it("is created once with exactly one outlet", async () => {
    expect(await pages.getLayoutPage()).toBeNull();
    const l = await pages.createLayoutPage();
    expect(l).toMatchObject({ isLayout: true, path: null, title: "Site layout" });
    expect(l.draft.nodes).toEqual([{ id: expect.any(String), type: LAYOUT_OUTLET, props: {} }]);
    expect((await pages.createLayoutPage()).id).toBe(l.id);
    const both = await Promise.all([pages.createLayoutPage(), pages.createLayoutPage()]);
    expect(both.map((x) => x.id)).toEqual([l.id, l.id]);
  });

  it("requires exactly one outlet at the root", async () => {
    const l = await pages.createLayoutPage();
    const outlet = l.draft.nodes[0];
    await expect(pages.updatePage(l.id, { draft: content([node("header")]) })).rejects.toMatchObject({ message: /exactly one/ });
    await expect(pages.updatePage(l.id, { draft: content([outlet, node(LAYOUT_OUTLET)]) })).rejects.toMatchObject({ message: /exactly one/ });
    await expect(pages.updatePage(l.id, { draft: content([node("box", {}, { s: [outlet] })]) })).rejects.toMatchObject({ message: /directly/ });
    const ok = await pages.updatePage(l.id, { draft: content([node("header"), outlet, node("footer")]) });
    expect(ok.draft.nodes.map((n) => n.type)).toEqual(["header", LAYOUT_OUTLET, "footer"]);
  });
});

describe("routePath", () => {
  async function blog() {
    await cols.createCollection({ slug: "posts", name: "Posts" });
    await cols.updateCollection("posts", { basePath: "/blog" });
    const t = await pages.createTemplatePage("posts");
    await pages.updatePage(t.id, { draft: content([node("article")]) });
    return t;
  }

  it("serves published pages; drafts only in draft mode", async () => {
    const p = await pages.createPage({ path: "/about", title: "About", draft: content([node("hero")]) });
    expect(await pages.routePath("/about")).toBeNull();
    expect(await pages.routePath("/about", { draft: true })).toMatchObject({ kind: "page", content: { nodes: [{ type: "hero" }] } });
    await pages.publishPage(p.id);
    await pages.updatePage(p.id, { draft: content([node("changed")]) });
    expect((await pages.routePath("/about"))!.content.nodes[0].type).toBe("hero");
    expect(await pages.routePath("/nope")).toBeNull();
    expect(await pages.routePath("/")).toBeNull();
  });

  it("serves published entries through the published template", async () => {
    const t = await blog();
    const e = await cols.createEntry("posts", { data: { title: "Hello" }, publish: true });
    expect(await pages.routePath("/blog/hello")).toBeNull();
    expect(await pages.routePath("/blog/hello", { draft: true })).toMatchObject({ kind: "entry", collectionSlug: "posts", entryId: e.id });
    await pages.publishPage(t.id);
    expect(await pages.routePath("/blog/hello")).toMatchObject({ kind: "entry", entryId: e.id, content: { nodes: [{ type: "article" }] } });
  });

  it("hides draft entries and unknown slugs on the live site", async () => {
    const t = await blog();
    await pages.publishPage(t.id);
    await cols.createEntry("posts", { data: { title: "Draft" } });
    expect(await pages.routePath("/blog/draft")).toBeNull();
    expect(await pages.routePath("/blog/draft", { draft: true })).toMatchObject({ kind: "entry" });
    expect(await pages.routePath("/blog/missing")).toBeNull();
    expect(await pages.routePath("/blog")).toBeNull();
  });

  it("a page at the same path wins over an entry", async () => {
    const t = await blog();
    await pages.publishPage(t.id);
    await cols.createEntry("posts", { data: { title: "Hello" }, publish: true });
    const p = await pages.createPage({ path: "/blog/hello", title: "Page" });
    await pages.publishPage(p.id);
    expect(await pages.routePath("/blog/hello")).toMatchObject({ kind: "page", page: { id: p.id } });
  });

  it("supports nested base paths", async () => {
    await cols.createCollection({ slug: "docs", name: "Docs" });
    await cols.updateCollection("docs", { basePath: "/help/docs" });
    const t = await pages.createTemplatePage("docs");
    await pages.publishPage(t.id);
    await cols.createEntry("docs", { data: { title: "Setup" }, publish: true });
    expect(await pages.routePath("/help/docs/setup")).toMatchObject({ kind: "entry", collectionSlug: "docs" });
    expect(await pages.routePath("/help/setup")).toBeNull();
  });

  it("serves entries at the top level when the base path is /, and pages still win", async () => {
    await cols.createCollection({ slug: "concepts", name: "Concepts" });
    await cols.updateCollection("concepts", { basePath: "/" });
    const t = await pages.createTemplatePage("concepts");
    await pages.updatePage(t.id, { draft: content([node("concept")]) });
    await pages.publishPage(t.id);
    const e = await cols.createEntry("concepts", { data: { title: "Studance" }, publish: true });
    expect(await pages.routePath("/studance")).toMatchObject({ kind: "entry", collectionSlug: "concepts", entryId: e.id });
    expect(await pages.routePath("/")).toBeNull();
    expect(await pages.routePath("/studance/x")).toBeNull();
    const home = await pages.createPage({ path: "/", title: "Home" });
    await pages.publishPage(home.id);
    expect(await pages.routePath("/")).toMatchObject({ kind: "page", page: { id: home.id } });
    const p = await pages.createPage({ path: "/studance", title: "Page" });
    await pages.publishPage(p.id);
    expect(await pages.routePath("/studance")).toMatchObject({ kind: "page", page: { id: p.id } });
  });
});
