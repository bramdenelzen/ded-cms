import { beforeEach, describe, expect, it } from "vitest";
import * as cols from "../../src/server/collections";
import { createTemplatePage, publishPage } from "../../src/server/pages";
import { resolveProps } from "../../src/server/resolve";
import { defineComponent, toComponentMeta, type ComponentMeta, type Node } from "../../src/shared/config";
import { f, type Entry } from "../../src/shared/fields";

const defs = [
  defineComponent({
    name: "post-list",
    fields: {
      heading: f.text(),
      posts: f.collectionQuery({ map: { title: { kind: "text", default: "title" }, image: { kind: "image", default: "cover" }, n: { kind: "number" } } }),
    },
    render: () => null,
  }),
  defineComponent({ name: "feature", fields: { pick: f.entry({ map: { title: { kind: "text", default: ["headline", "title"] } } }) }, render: () => null }),
  defineComponent({
    name: "article",
    fields: {
      title: f.text(),
      body: f.richText(),
      intro: f.textarea(),
      date: f.date(),
      views: f.number(),
      cover: f.image(),
      cta: f.link(),
      rows: f.list({ fields: { label: f.text(), link: f.link(), posts: f.collectionQuery() } }),
      plain: f.boolean(),
    },
    render: () => null,
  }),
];
const components = new Map<string, ComponentMeta>(defs.map((d) => [d.name, toComponentMeta(d)]));
const node = (type: string, props: Record<string, unknown>, id = type): Node => ({ id, type, props });

let entry: Entry;

beforeEach(async () => {
  await cols.createCollection({
    slug: "posts",
    name: "Posts",
    fields: [
      { key: "title", label: "Title", type: "text" },
      { key: "category", label: "Category", type: "select", options: [{ label: "News", value: "news" }] },
      { key: "views", label: "Views", type: "number" },
      { key: "cover", label: "Cover", type: "image" },
      { key: "published", label: "Date", type: "date" },
    ],
  });
  await cols.updateCollection("posts", { basePath: "/blog" });
  await publishPage((await createTemplatePage("posts")).id);
  const cover = { id: "m1", url: "/img.png", alt: "", width: 10, height: 10 };
  const e = await cols.createEntry("posts", { data: { title: "Hello", category: "news", views: 3, cover, published: "2026-01-02" }, publish: true });
  await cols.createEntry("posts", { data: { title: "Draft only" } });
  entry = (await cols.findEntryById("posts", e.id))!;
});

describe("resolveProps", () => {
  it("returns nothing for plain props", async () => {
    expect(await resolveProps([node("article", { title: "Hi", views: 3, plain: true })], components, { draft: false })).toEqual({});
  });

  it("ignores unknown component types", async () => {
    expect(await resolveProps([node("gone", { posts: { collection: "posts" } })], components, { draft: false })).toEqual({});
  });

  it("resolves collection queries with the field map (defaults and choices)", async () => {
    const out = await resolveProps([node("post-list", { heading: "x", posts: { collection: "posts", limit: 5 } })], components, { draft: false });
    expect(Object.keys(out["post-list"])).toEqual(["posts"]);
    const [p] = out["post-list"].posts as Entry[];
    expect(p).toMatchObject({ slug: "hello", url: "/blog/hello", fields: { title: "Hello", image: { url: "/img.png" }, n: null } });
    const chosen = await resolveProps(
      [node("post-list", { posts: { collection: "posts", map: { title: "category", n: "views", image: "" } } })],
      components,
      { draft: false },
    );
    expect((chosen["post-list"].posts as Entry[])[0].fields).toEqual({ title: "news", image: null, n: 3 });
  });

  it("includes drafts in draft mode", async () => {
    const out = await resolveProps([node("post-list", { posts: { collection: "posts" } })], components, { draft: true });
    expect((out["post-list"].posts as Entry[]).map((e) => e.data.title).sort()).toEqual(["Draft only", "Hello"]);
  });

  it("an empty query or unknown collection gives []", async () => {
    const out = await resolveProps(
      [node("post-list", { posts: null }, "a"), node("post-list", { posts: { collection: "nope" } }, "b")],
      components,
      { draft: false },
    );
    expect(out).toEqual({ a: { posts: [] }, b: { posts: [] } });
  });

  it("resolves entry references (or null)", async () => {
    const out = await resolveProps(
      [
        node("feature", { pick: { collection: "posts", id: entry.id } }, "a"),
        node("feature", { pick: { collection: "posts", id: "00000000-0000-0000-0000-000000000000" } }, "b"),
        node("feature", { pick: null }, "c"),
      ],
      components,
      { draft: false },
    );
    expect(out.a.pick).toMatchObject({ id: entry.id, fields: { title: "Hello" } });
    expect(out.b.pick).toBeNull();
    expect(out.c.pick).toBeNull();
  });

  it("resolves nodes inside slots", async () => {
    const tree: Node[] = [{ id: "box", type: "gone", props: {}, slots: { s: [node("post-list", { posts: { collection: "posts" } }, "inner")] } }];
    expect(Object.keys(await resolveProps(tree, components, { draft: false }))).toEqual(["inner"]);
  });

  describe("on a template page", () => {
    it("binds whole fields with type checks", async () => {
      const out = await resolveProps(
        [
          node("article", {
            title: { $bind: "category" },
            views: { $bind: "views" },
            cover: { $bind: "cover" },
            date: { $bind: "published" },
            intro: { $bind: "missing" },
          }),
        ],
        components,
        { draft: false, entry },
      );
      expect(out.article).toEqual({ title: "News", views: 3, cover: entry.data.cover, date: "2026-01-02", intro: "" });
    });

    it("gives empty values when a bound field has the wrong shape", async () => {
      const out = await resolveProps(
        [node("article", { views: { $bind: "title" }, cover: { $bind: "title" }, date: { $bind: "views" } })],
        components,
        { draft: false, entry },
      );
      expect(out.article).toEqual({ views: null, cover: null, date: "" });
    });

    it("fills {tokens} in text fields only", async () => {
      const out = await resolveProps(
        [node("article", { title: "About {title}", body: "**{title}** in {category}", intro: "{nope} stays", views: 1 })],
        components,
        { draft: false, entry },
      );
      expect(out.article).toEqual({ title: "About Hello", body: "**Hello** in News", intro: "{nope} stays" });
    });

    it("tokens are not resolved without an entry", async () => {
      expect(await resolveProps([node("article", { title: "About {title}" })], components, { draft: false })).toEqual({});
    });

    it("resolves links part by part and keeps hrefs safe", async () => {
      const out = await resolveProps(
        [node("article", { cta: { label: "Read {title}", href: { $bind: "$url" }, newTab: true } })],
        components,
        { draft: false, entry },
      );
      expect(out.article.cta).toEqual({ label: "Read Hello", href: "/blog/hello", newTab: true });
      const evil = await cols.createEntry("posts", { data: { title: "javascript:alert(1)" }, publish: true });
      const evilEntry = (await cols.findEntryById("posts", evil.id))!;
      const bad = await resolveProps([node("article", { cta: { label: "x", href: { $bind: "title" } } })], components, {
        draft: false,
        entry: evilEntry,
      });
      expect((bad.article.cta as { href: string }).href).toBe("#");
    });

    it("resolves bindings, tokens and queries inside list rows", async () => {
      const out = await resolveProps(
        [
          node("article", {
            rows: [
              { label: "{title}", link: { label: { $bind: "title" }, href: "/x" } },
              { label: "plain", posts: { collection: "posts" } },
              "not-an-object",
            ],
          }),
        ],
        components,
        { draft: false, entry },
      );
      const rows = out.article.rows as Record<string, unknown>[];
      // A query field without a value resolves to an empty list.
      expect(rows[0]).toEqual({ label: "Hello", link: { label: "Hello", href: "/x" }, posts: [] });
      expect(rows[1].label).toBe("plain");
      expect((rows[1].posts as Entry[]).map((e) => e.data.title)).toEqual(["Hello"]);
    });

    it("uses the pseudo fields slug and $url", async () => {
      const out = await resolveProps([node("article", { title: "{slug} at {$url}" })], components, { draft: false, entry });
      expect(out.article.title).toBe("hello at /blog/hello");
    });
  });
});
