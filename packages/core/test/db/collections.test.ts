import { describe, expect, it, vi } from "vitest";
import * as cols from "../../src/server/collections";
import { sql } from "../../src/server/db";
import { createPage, createTemplatePage, publishPage, updatePage } from "../../src/server/pages";
import type { CollectionField } from "../../src/shared/fields";
import { content, node } from "../helpers/fixtures";

const posts = () =>
  cols.createCollection({
    slug: "posts",
    name: "Posts",
    fields: [
      { key: "title", label: "Title", type: "text", required: true },
      { key: "summary", label: "", type: "textarea" },
      { key: "category", label: "Category", type: "select", options: [{ label: "News", value: "news" }, { label: "Tips", value: "tips" }] },
      { key: "views", label: "Views", type: "number" },
      { key: "cover", label: "Cover", type: "image" },
    ],
  });

describe("collections", () => {
  it("creates a collection with a default title field", async () => {
    const c = await cols.createCollection({ slug: "faq", name: "  FAQ " });
    expect(c).toMatchObject({
      slug: "faq",
      name: "FAQ",
      kind: "collection",
      source: "admin",
      fields: [{ key: "title", label: "Title", type: "text", required: true }],
      titleField: "title",
      basePath: null,
      templatePageId: null,
      templatePublished: false,
      entryCount: 0,
    });
  });

  it("uses the first text field as title field and labels unlabeled fields", async () => {
    const c = await posts();
    expect(c.titleField).toBe("title");
    expect(c.fields.find((f) => f.key === "summary")!.label).toBe("Summary");
    const noText = await cols.createCollection({ slug: "nums", name: "Nums", fields: [{ key: "n", label: "N", type: "number" }] });
    expect(noText.titleField).toBeNull();
  });

  it("validates slug, name and fields", async () => {
    await expect(cols.createCollection({ slug: "Bad Slug", name: "x" })).rejects.toMatchObject({ status: 400 });
    await expect(cols.createCollection({ slug: "ok", name: "  " })).rejects.toMatchObject({ status: 400 });
    await expect(cols.createCollection({ slug: "ok", name: "x", fields: [{ key: "1bad", label: "", type: "text" }] })).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      cols.createCollection({ slug: "ok", name: "x", fields: [{ key: "a", label: "", type: "menu" as never }] }),
    ).rejects.toMatchObject({ status: 400, message: 'Unknown field type "menu"' });
    await expect(cols.createCollection({ slug: "ok", name: "x", fields: [{ key: "a", label: "", type: "select" }] })).rejects.toMatchObject({
      status: 400,
      message: "Select fields need at least one option",
    });
  });

  it("strips options from non-select and collection from non-entry fields", async () => {
    const c = await cols.createCollection({
      slug: "x",
      name: "X",
      fields: [
        { key: "a", label: "A", type: "text", options: [{ label: "x", value: "x" }], collection: "posts" },
        { key: "b", label: "B", type: "entry", collection: "posts" },
      ],
    });
    expect(c.fields[0]).not.toHaveProperty("options");
    expect(c.fields[0].collection).toBeUndefined();
    expect(c.fields[1].collection).toBe("posts");
  });

  it("refuses a duplicate slug", async () => {
    await posts();
    await expect(posts()).rejects.toMatchObject({ status: 409 });
  });

  it("lists marketer collections only, globals first by kind order", async () => {
    await posts();
    await cols.createCollection({ slug: "settings", name: "Settings", kind: "global" });
    await cols.syncCodeCollections([{ slug: "leads", name: "Leads", fields: { email: { type: "text" } } }]);
    expect((await cols.listCollections()).map((c) => c.slug)).toEqual(["posts", "settings"]);
    expect((await cols.listCollections({ includeCode: true })).map((c) => c.slug).sort()).toEqual(["leads", "posts", "settings"]);
  });

  it("hides code collections unless asked", async () => {
    await cols.syncCodeCollections([{ slug: "leads", name: "Leads", fields: { email: { type: "text" } } }]);
    await expect(cols.getCollection("leads")).rejects.toMatchObject({ status: 404 });
    expect((await cols.getCollection("leads", { includeCode: true })).source).toBe("code");
    await expect(cols.getCollection("nope")).rejects.toMatchObject({ status: 404 });
  });

  it("updates name, title field and base path", async () => {
    await posts();
    const c = await cols.updateCollection("posts", { name: "Blog", titleField: "summary", basePath: "/blog" });
    expect(c).toMatchObject({ name: "Blog", titleField: "summary", basePath: "/blog" });
    // Empty values clear, undefined keeps.
    expect(await cols.updateCollection("posts", { basePath: "" })).toMatchObject({ basePath: null, titleField: "summary", name: "Blog" });
    expect(await cols.updateCollection("posts", { name: "  " })).toMatchObject({ name: "Blog" });
  });

  it("validates title field and base path", async () => {
    await posts();
    await expect(cols.updateCollection("posts", { titleField: "nope" })).rejects.toMatchObject({ status: 400 });
    for (const basePath of ["blog", "/Blog", "/blog/", "/a b", "/../x"]) {
      await expect(cols.updateCollection("posts", { basePath })).rejects.toMatchObject({ status: 400 });
    }
    expect(await cols.updateCollection("posts", { basePath: "/" })).toMatchObject({ basePath: "/" });
    await cols.updateCollection("posts", { basePath: "/news/archive" });
    await cols.createCollection({ slug: "other", name: "Other" });
    await expect(cols.updateCollection("other", { basePath: "/news/archive" })).rejects.toMatchObject({ status: 409 });
  });

  it("deletes a collection only when it has no entries and no page uses it", async () => {
    await posts();
    const e = await cols.createEntry("posts", { data: { title: "A" } });
    await expect(cols.deleteCollection("posts")).rejects.toMatchObject({ status: 409 });
    await cols.deleteEntry(e.id);
    const page = await createPage({ path: "/", title: "Home", draft: content([node("list", { q: { collection: "posts", limit: 3 } })]) });
    await expect(cols.deleteCollection("posts")).rejects.toMatchObject({ status: 409, details: { pages: [{ id: page.id, title: "Home" }] } });
    await updatePage(page.id, { draft: content([]) });
    await cols.deleteCollection("posts");
    await expect(cols.getCollection("posts")).rejects.toMatchObject({ status: 404 });
  });

  it("a page reference in the published version also blocks deletion", async () => {
    await posts();
    const page = await createPage({ path: "/", title: "Home", draft: content([node("card", { pick: { collection: "posts", id: "x" } })]) });
    await publishPage(page.id);
    await updatePage(page.id, { draft: content([]) });
    await expect(cols.deleteCollection("posts")).rejects.toMatchObject({ status: 409 });
  });

  it("does not treat a plain 'collection' prop as a reference", async () => {
    await posts();
    await createPage({ path: "/", title: "Home", draft: content([node("label", { collection: "posts" })]) });
    await expect(cols.deleteCollection("posts")).resolves.toBeUndefined();
  });
});

describe("fields", () => {
  it("adds fields and refuses duplicate keys", async () => {
    await posts();
    const c = await cols.addField("posts", { key: "author", label: "", type: "text" });
    expect(c.fields.at(-1)).toMatchObject({ key: "author", label: "Author" });
    await expect(cols.addField("posts", { key: "author", label: "", type: "text" })).rejects.toMatchObject({ status: 409 });
  });

  it("updates a field but never its key", async () => {
    await posts();
    const c = await cols.updateField("posts", "summary", { key: "renamed", label: "Intro", required: true } as Partial<CollectionField>);
    expect(c.fields.find((f) => f.key === "summary")).toMatchObject({ label: "Intro", required: true });
    expect(c.fields.some((f) => f.key === "renamed")).toBe(false);
    await expect(cols.updateField("posts", "nope", {})).rejects.toMatchObject({ status: 404 });
  });

  it("allows a type change only while the field holds no data", async () => {
    await posts();
    expect((await cols.updateField("posts", "summary", { type: "richText" })).fields.find((f) => f.key === "summary")!.type).toBe("richText");
    await cols.createEntry("posts", { data: { title: "A", summary: "x" } });
    await expect(cols.updateField("posts", "summary", { type: "text" })).rejects.toMatchObject({ status: 409, details: { entries: 1 } });
  });

  it("archives a field (data kept, no type change needed)", async () => {
    await posts();
    await cols.createEntry("posts", { data: { title: "A", summary: "keep" } });
    const c = await cols.updateField("posts", "summary", { archived: true });
    expect(c.fields.find((f) => f.key === "summary")!.archived).toBe(true);
    const [e] = (await cols.listEntries("posts")).entries;
    expect(e.data.summary).toBe("keep");
  });

  it("reorders fields and requires every field exactly once", async () => {
    await posts();
    const keys = ["cover", "views", "category", "summary", "title"];
    expect((await cols.reorderFields("posts", keys)).fields.map((f) => f.key)).toEqual(keys);
    await expect(cols.reorderFields("posts", keys.slice(1))).rejects.toMatchObject({ status: 400 });
    await expect(cols.reorderFields("posts", ["cover", "cover", "category", "summary", "title"])).rejects.toMatchObject({ status: 400 });
  });

  describe("usage check before delete", () => {
    it("an unused field can be deleted", async () => {
      await posts();
      expect(await cols.fieldUsage("posts", "views")).toEqual({ inUse: false, entries: 0, pages: [], isTitleField: false });
      const c = await cols.deleteField("posts", "views");
      expect(c.fields.some((f) => f.key === "views")).toBe(false);
    });

    it("unknown fields are a 404", async () => {
      await posts();
      await expect(cols.fieldUsage("posts", "nope")).rejects.toMatchObject({ status: 404 });
    });

    it("empty values don't count: null, '', [], false", async () => {
      await posts();
      await cols.addField("posts", { key: "flag", label: "", type: "boolean" });
      for (const [i, v] of [null, "", [], false].entries()) await cols.createEntry("posts", { data: { title: `t${i}`, flag: v, summary: v } });
      expect((await cols.fieldUsage("posts", "flag")).entries).toBe(0);
      expect((await cols.fieldUsage("posts", "summary")).entries).toBe(0);
    });

    it("counts entries with a value in the draft or the published version", async () => {
      await posts();
      const a = await cols.createEntry("posts", { data: { title: "A", views: 0 } });
      expect((await cols.fieldUsage("posts", "views")).entries).toBe(1);
      await cols.publishEntry(a.id);
      await cols.updateEntry(a.id, { data: { views: null } });
      expect((await cols.fieldUsage("posts", "views")).entries).toBe(1);
      await expect(cols.deleteField("posts", "views")).rejects.toMatchObject({ status: 409, message: /1 entry has a value/ });
    });

    it("the title field is in use", async () => {
      await posts();
      expect(await cols.fieldUsage("posts", "title")).toMatchObject({ inUse: true, isTitleField: true });
      await expect(cols.deleteField("posts", "title")).rejects.toMatchObject({ message: /it is the title field/ });
    });

    it.each([
      ["a filter", { collection: "posts", filters: [{ field: "views", op: "eq", value: "1" }], limit: 3 }],
      ["a sort", { collection: "posts", sort: { field: "views", dir: "asc" } }],
      ["a map choice", { collection: "posts", id: "x", map: { count: "views" } }],
    ])("pages that use it in %s", async (_, value) => {
      await posts();
      const page = await createPage({ path: "/p", title: "P", draft: content([node("box", {}, { s: [node("list", { q: value })] })]) });
      const usage = await cols.fieldUsage("posts", "views");
      expect(usage).toMatchObject({ inUse: true, pages: [{ id: page.id, title: "P" }] });
    });

    it("a query on another collection does not count", async () => {
      await posts();
      await createPage({ path: "/p", title: "P", draft: content([node("list", { q: { collection: "other", sort: { field: "views", dir: "asc" } } })]) });
      expect((await cols.fieldUsage("posts", "views")).inUse).toBe(false);
    });

    it("template pages that bind it or use it as a {token}", async () => {
      await posts();
      const t = await createTemplatePage("posts");
      await updatePage(t.id, { draft: content([node("heading", { text: { $bind: "views" } })]) });
      expect((await cols.fieldUsage("posts", "views")).pages).toEqual([{ id: t.id, title: "Posts template" }]);
      await updatePage(t.id, { draft: content([node("heading", { text: "Seen {views} times" })]) });
      expect((await cols.fieldUsage("posts", "views")).inUse).toBe(true);
      await updatePage(t.id, { draft: content([node("heading", { text: "nothing" })]) });
      expect((await cols.fieldUsage("posts", "views")).inUse).toBe(false);
    });

    it("bindings on a normal page are not about this collection", async () => {
      await posts();
      await createPage({ path: "/p", title: "P", draft: content([node("heading", { text: { $bind: "views" } })]) });
      expect((await cols.fieldUsage("posts", "views")).inUse).toBe(false);
    });
  });
});

describe("entries", () => {
  it("creates an entry with a slug from the title field", async () => {
    await posts();
    const e = await cols.createEntry("posts", { data: { title: "Héllo, Wörld! 2026" } });
    expect(e).toMatchObject({ slug: "hello-world-2026", status: "draft", publishedData: null, publishedAt: null });
  });

  it("normalizes explicit slugs and allows no slug", async () => {
    await posts();
    expect((await cols.createEntry("posts", { slug: "  --My Post--  ", data: {} })).slug).toBe("my-post");
    expect((await cols.createEntry("posts", { slug: "!!!", data: {} })).slug).toBeNull();
    expect((await cols.createEntry("posts", { data: {} })).slug).toBeNull();
  });

  it("refuses a duplicate slug in the same collection only", async () => {
    await posts();
    await cols.createCollection({ slug: "pages2", name: "Pages2" });
    await cols.createEntry("posts", { data: { title: "Same" } });
    await expect(cols.createEntry("posts", { data: { title: "Same" } })).rejects.toMatchObject({ status: 409 });
    await expect(cols.createEntry("pages2", { data: { title: "Same" } })).resolves.toMatchObject({ slug: "same" });
  });

  it("keeps only schema fields in the data", async () => {
    await posts();
    const e = await cols.createEntry("posts", { data: { title: "A", hacker: "x", views: 3 } });
    expect(e.data).toEqual({ title: "A", views: 3 });
  });

  it("checks required fields on publish, not on save", async () => {
    await posts();
    const e = await cols.createEntry("posts", { data: { summary: "no title" } });
    await expect(cols.publishEntry(e.id)).rejects.toMatchObject({ status: 400, message: "Required: Title", details: { fields: ["title"] } });
    await expect(cols.createEntry("posts", { data: { title: "" }, publish: true })).rejects.toMatchObject({ status: 400 });
  });

  it("archived required fields are not required", async () => {
    await posts();
    await cols.updateField("posts", "title", { archived: true });
    await expect(cols.createEntry("posts", { data: {}, publish: true })).resolves.toMatchObject({ status: "published" });
  });

  it("tracks draft / published / changed", async () => {
    await posts();
    const e = await cols.createEntry("posts", { data: { title: "A" } });
    const pub = await cols.publishEntry(e.id);
    expect(pub.status).toBe("published");
    expect(pub.publishedData).toEqual({ title: "A" });
    const firstPublish = pub.publishedAt;
    const changed = await cols.updateEntry(e.id, { data: { summary: "new" } });
    expect(changed).toMatchObject({ status: "changed", data: { title: "A", summary: "new" }, publishedData: { title: "A" } });
    // Publishing again keeps the first publish date.
    expect((await cols.publishEntry(e.id)).publishedAt).toBe(firstPublish);
    const un = await cols.unpublishEntry(e.id);
    expect(un).toMatchObject({ status: "draft", publishedData: null, publishedAt: null });
  });

  it("updateEntry merges data, keeps or changes the slug", async () => {
    await posts();
    const e = await cols.createEntry("posts", { data: { title: "A", views: 1 } });
    expect(await cols.updateEntry(e.id, { data: { views: 2 } })).toMatchObject({ slug: "a", data: { title: "A", views: 2 } });
    expect((await cols.updateEntry(e.id, { slug: "New Slug" })).slug).toBe("new-slug");
    expect((await cols.updateEntry(e.id, { slug: null })).slug).toBeNull();
    const other = await cols.createEntry("posts", { data: { title: "B" } });
    await expect(cols.updateEntry(other.id, { slug: "b" })).resolves.toBeTruthy();
    await cols.updateEntry(e.id, { slug: "taken" });
    await expect(cols.updateEntry(other.id, { slug: "taken" })).rejects.toMatchObject({ status: 409 });
  });

  it("getEntry hides entries of code collections", async () => {
    await cols.syncCodeCollections([{ slug: "leads", name: "Leads", fields: { email: { type: "text" } } }]);
    const e = await cols.createEntry("leads", { data: { email: "a@b.c" } }, { includeCode: true });
    await expect(cols.getEntry(e.id)).rejects.toMatchObject({ status: 404 });
    await expect(cols.updateEntry(e.id, { data: {} })).rejects.toMatchObject({ status: 404 });
    await expect(cols.deleteEntry(e.id)).rejects.toMatchObject({ status: 404 });
  });

  it("getEntry on an unknown id is a 404", async () => {
    await expect(cols.getEntry("00000000-0000-0000-0000-000000000000")).rejects.toMatchObject({ status: 404 });
  });

  it("lists newest first, searches data and slug, paginates", async () => {
    await posts();
    for (const title of ["Apple pie", "Banana bread", "Cherry tart"]) {
      await cols.createEntry("posts", { data: { title } });
      await sql()`select pg_sleep(0.01)`;
    }
    const all = await cols.listEntries("posts");
    expect(all.total).toBe(3);
    expect(all.entries.map((e) => e.data.title)).toEqual(["Cherry tart", "Banana bread", "Apple pie"]);
    expect((await cols.listEntries("posts", { q: "BREAD" })).entries.map((e) => e.slug)).toEqual(["banana-bread"]);
    expect((await cols.listEntries("posts", { q: "cherry-tart" })).total).toBe(1);
    const page2 = await cols.listEntries("posts", { limit: 1, offset: 1 });
    expect([page2.total, page2.entries[0].data.title]).toEqual([3, "Banana bread"]);
  });

  it("search input is a parameter, not SQL", async () => {
    await posts();
    await cols.createEntry("posts", { data: { title: "x" } });
    expect((await cols.listEntries("posts", { q: "' or 1=1 --" })).total).toBe(0);
  });

  it("globals have one entry, created on first access, without a slug", async () => {
    await cols.createCollection({ slug: "settings", name: "Settings", kind: "global" });
    const a = await cols.getGlobalEntry("settings");
    const b = await cols.getGlobalEntry("settings");
    expect(a.entry.id).toBe(b.entry.id);
    expect(a.entry.data).toEqual({});
    const e = await cols.createEntry("settings", { slug: "ignored", data: { title: "x" } });
    expect(e.slug).toBeNull();
    await posts();
    await expect(cols.getGlobalEntry("posts")).rejects.toMatchObject({ status: 400 });
  });
});

describe("public reads", () => {
  async function blog() {
    await posts();
    await cols.updateCollection("posts", { basePath: "/blog" });
    const a = await cols.createEntry("posts", { data: { title: "Alpha", category: "news", views: 5, summary: "first" }, publish: true });
    await sql()`select pg_sleep(0.01)`;
    const b = await cols.createEntry("posts", { data: { title: "Beta", category: "tips", views: 50, summary: "second" }, publish: true });
    await sql()`select pg_sleep(0.01)`;
    const c = await cols.createEntry("posts", { data: { title: "Gamma", category: "news", views: 7 } });
    return { a, b, c };
  }

  it("entryUrl needs a base path, a template and a slug; live needs a published template", () => {
    const c = { basePath: "/blog", templatePageId: "t", templatePublished: false };
    expect(cols.entryUrl(c, "a")).toBeNull();
    expect(cols.entryUrl(c, "a", true)).toBe("/blog/a");
    expect(cols.entryUrl({ ...c, templatePublished: true }, "a")).toBe("/blog/a");
    expect(cols.entryUrl({ ...c, templatePublished: true }, null)).toBeNull();
    expect(cols.entryUrl({ ...c, basePath: null, templatePublished: true }, "a")).toBeNull();
    expect(cols.entryUrl({ ...c, basePath: "/", templatePublished: true }, "a")).toBe("/a");
    expect(cols.entryUrl({ ...c, templatePageId: null, templatePublished: true }, "a")).toBeNull();
  });

  it("queryEntries returns only published data on the live site", async () => {
    await blog();
    const live = await cols.queryEntries({ collection: "posts" });
    expect(live.map((e) => e.data.title)).toEqual(["Beta", "Alpha"]);
    expect(live[0]).toMatchObject({ collection: "posts", slug: "beta", url: null, fields: {}, publishedAt: expect.any(String) });
    const draft = await cols.queryEntries({ collection: "posts" }, { draft: true });
    expect(draft.map((e) => e.data.title)).toEqual(["Beta", "Alpha", "Gamma"]);
  });

  it("queryEntries shows the published version, not later draft edits", async () => {
    const { a } = await blog();
    await cols.updateEntry(a.id, { data: { title: "Alpha (draft)" } });
    expect((await cols.queryEntries({ collection: "posts" })).map((e) => e.data.title)).toContain("Alpha");
    expect((await cols.queryEntries({ collection: "posts" }, { draft: true })).map((e) => e.data.title)).toContain("Alpha (draft)");
  });

  it("filters with eq, neq and contains", async () => {
    await blog();
    const titles = async (filters: Parameters<typeof cols.queryEntries>[0]["filters"]) =>
      (await cols.queryEntries({ collection: "posts", filters }, { draft: true })).map((e) => e.data.title).sort();
    expect(await titles([{ field: "category", op: "eq", value: "news" }])).toEqual(["Alpha", "Gamma"]);
    expect(await titles([{ field: "category", op: "neq", value: "news" }])).toEqual(["Beta"]);
    expect(await titles([{ field: "summary", op: "contains", value: "SEC" }])).toEqual(["Beta"]);
    expect(await titles([{ field: "summary", op: "neq", value: "first" }])).toEqual(["Beta", "Gamma"]);
    expect(
      await titles([
        { field: "category", op: "eq", value: "news" },
        { field: "views", op: "eq", value: "7" },
      ]),
    ).toEqual(["Gamma"]);
  });

  it("ignores filters and sorts on fields that are not in the schema", async () => {
    await blog();
    const r = await cols.queryEntries({
      collection: "posts",
      filters: [{ field: "x'); drop table cms_entries; --", op: "eq", value: "1" }],
      sort: { field: "nope", dir: "asc" },
    });
    expect(r).toHaveLength(2);
  });

  it("sorts by a field (as text) or by publish date", async () => {
    await blog();
    const order = async (sort: { field: string; dir: "asc" | "desc" }) =>
      (await cols.queryEntries({ collection: "posts", sort }, { draft: true })).map((e) => e.data.title);
    expect(await order({ field: "title", dir: "asc" })).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(await order({ field: "title", dir: "desc" })).toEqual(["Gamma", "Beta", "Alpha"]);
    expect(await order({ field: "publishedAt", dir: "asc" })).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(await order({ field: "publishedAt", dir: "desc" })).toEqual(["Beta", "Alpha", "Gamma"]);
  });

  it("clamps the limit to 1..100 (default 10)", async () => {
    await posts();
    for (let i = 0; i < 12; i++) await cols.createEntry("posts", { data: { title: `T${i}` }, publish: true });
    expect(await cols.queryEntries({ collection: "posts" })).toHaveLength(10);
    expect(await cols.queryEntries({ collection: "posts", limit: 0 })).toHaveLength(1);
    expect(await cols.queryEntries({ collection: "posts", limit: -4 })).toHaveLength(1);
    expect(await cols.queryEntries({ collection: "posts", limit: 1000 })).toHaveLength(12);
  });

  it("returns [] for unknown collections and code collections unless allowed", async () => {
    expect(await cols.queryEntries({ collection: "nope" })).toEqual([]);
    await cols.syncCodeCollections([{ slug: "leads", name: "Leads", fields: { email: { type: "text" } } }]);
    await cols.createEntry("leads", { data: { email: "a@b.c" }, publish: true }, { includeCode: true });
    expect(await cols.queryEntries({ collection: "leads" })).toEqual([]);
    expect(await cols.queryEntries({ collection: "leads" }, { includeCode: true })).toHaveLength(1);
  });

  it("gives entries a URL once the template is published", async () => {
    await blog();
    const t = await createTemplatePage("posts");
    expect((await cols.queryEntries({ collection: "posts" }))[0].url).toBeNull();
    expect((await cols.queryEntries({ collection: "posts" }, { draft: true }))[0].url).toBe("/blog/beta");
    await publishPage(t.id);
    expect((await cols.queryEntries({ collection: "posts" }))[0].url).toBe("/blog/beta");
  });

  it("findEntryById respects draft and collection", async () => {
    const { a, c } = await blog();
    expect(await cols.findEntryById("posts", a.id)).toMatchObject({ id: a.id, data: { title: "Alpha" } });
    expect(await cols.findEntryById("posts", c.id)).toBeNull();
    expect(await cols.findEntryById("posts", c.id, { draft: true })).toMatchObject({ id: c.id });
    expect(await cols.findEntryById("posts", "not-a-uuid")).toBeNull();
    expect(await cols.findEntryById("nope", a.id)).toBeNull();
    await cols.createCollection({ slug: "other", name: "Other" });
    expect(await cols.findEntryById("other", a.id)).toBeNull();
  });

  it("listPublicPaths lists published pages and live entries, minus noIndex and duplicates", async () => {
    await blog();
    const home = await createPage({ path: "/", title: "Home" });
    await publishPage(home.id);
    const hidden = await createPage({ path: "/secret", title: "Secret", draft: content([], { noIndex: true }) });
    await publishPage(hidden.id);
    await createPage({ path: "/draft-only", title: "Draft" });
    // No template yet: entries are not live.
    expect((await cols.listPublicPaths()).map((p) => p.path)).toEqual(["/"]);
    const t = await createTemplatePage("posts");
    await publishPage(t.id);
    const paths = await cols.listPublicPaths();
    expect(paths.map((p) => p.path)).toEqual(["/", "/blog/beta", "/blog/alpha"]);
    for (const p of paths) expect(new Date(p.lastModified).getTime()).not.toBeNaN();
    // A page at an entry's URL wins, so the URL is listed once.
    const clash = await createPage({ path: "/blog/alpha", title: "Clash" });
    await publishPage(clash.id);
    expect((await cols.listPublicPaths()).filter((p) => p.path === "/blog/alpha")).toHaveLength(1);
    // A noIndex template hides all entries.
    await updatePage(t.id, { draft: content([], { noIndex: true }) });
    await publishPage(t.id);
    expect((await cols.listPublicPaths()).map((p) => p.path)).toEqual(["/", "/blog/alpha"]);
  });

  it("listPublicPaths lists top-level entries of a collection with base path /", async () => {
    await blog();
    await cols.updateCollection("posts", { basePath: "/" });
    const t = await createTemplatePage("posts");
    await publishPage(t.id);
    expect((await cols.listPublicPaths()).map((p) => p.path)).toEqual(["/beta", "/alpha"]);
  });
});

describe("code collections", () => {
  it("syncs the schema from code and updates it on the next sync", async () => {
    await cols.syncCodeCollections([
      { slug: "leads", name: "Leads", admin: "inbox", fields: { email: { type: "text", required: true }, fullName: { type: "text" } } },
    ]);
    let c = await cols.getCollection("leads", { includeCode: true });
    expect(c).toMatchObject({ source: "code", kind: "collection" });
    expect(c.fields.map((f) => [f.key, f.label])).toEqual([
      ["email", "Email"],
      ["fullName", "Full Name"],
    ]);
    const [{ admin_view }] = await sql()`select admin_view from cms_collections where slug = 'leads'`;
    expect(admin_view).toBe("inbox");
    await cols.syncCodeCollections([{ slug: "leads", name: "Contact", fields: { email: { type: "text", label: "E-mail" } } }]);
    c = await cols.getCollection("leads", { includeCode: true });
    expect(c.name).toBe("Contact");
    expect(c.fields.map((f) => f.label)).toEqual(["E-mail"]);
    const [{ admin_view: after }] = await sql()`select admin_view from cms_collections where slug = 'leads'`;
    expect(after).toBe("hidden");
  });

  it("does not take over a marketer collection with the same slug", async () => {
    await posts();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await cols.syncCodeCollections([{ slug: "posts", name: "Code posts", fields: { a: { type: "text" } } }]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"posts" clashes'));
    warn.mockRestore();
    expect((await cols.getCollection("posts")).name).toBe("Posts");
  });

  it("rejects invalid field definitions", async () => {
    await expect(cols.syncCodeCollections([{ slug: "x", name: "X", fields: { "bad key": { type: "text" } } }])).rejects.toMatchObject({ status: 400 });
  });

  it("marketer API cannot edit code collections", async () => {
    await cols.syncCodeCollections([{ slug: "leads", name: "Leads", fields: { email: { type: "text" } } }]);
    await expect(cols.updateCollection("leads", { name: "x" })).rejects.toMatchObject({ status: 404 });
    await expect(cols.addField("leads", { key: "x", label: "", type: "text" })).rejects.toMatchObject({ status: 404 });
    await expect(cols.deleteCollection("leads")).rejects.toMatchObject({ status: 404 });
    await expect(cols.createEntry("leads", { data: {} })).rejects.toMatchObject({ status: 404 });
  });
});
