import { describe, expect, it } from "vitest";
import {
  BIND_COMPATIBLE,
  COLLECTION_FIELD_TYPES,
  ENTRY_MAP_COMPATIBLE,
  ENTRY_SLUG,
  ENTRY_URL,
  MENU_DEFAULT_DEPTH,
  collectionFieldToField,
  defaultProps,
  defaultValue,
  entryMapEmpty,
  entryMapFieldKey,
  entryText,
  f,
  fieldLabel,
  hasTokens,
  interpolate,
  normalizeMenu,
  safeHref,
  titleCase,
  type CollectionField,
} from "../../src/shared/fields";

describe("titleCase / fieldLabel", () => {
  it.each([
    ["title", "Title"],
    ["heroImage", "Hero Image"],
    ["cta_label", "Cta label"],
    ["cta-label", "Cta label"],
    ["seoTitle2", "Seo Title2"],
    ["item2Label", "Item2 Label"],
    ["", ""],
  ])("%s -> %s", (key, expected) => {
    expect(titleCase(key)).toBe(expected);
  });

  it("prefers an explicit label", () => {
    expect(fieldLabel("heroImage", { label: "Background" })).toBe("Background");
    expect(fieldLabel("heroImage", {})).toBe("Hero Image");
  });
});

describe("field builders", () => {
  it("set the type and keep options", () => {
    expect(f.text({ required: true })).toEqual({ type: "text", required: true });
    expect(f.textarea()).toEqual({ type: "textarea" });
    expect(f.richText()).toEqual({ type: "richText" });
    expect(f.number({ min: 1 })).toEqual({ type: "number", min: 1 });
    expect(f.boolean()).toEqual({ type: "boolean" });
    expect(f.date()).toEqual({ type: "date" });
    expect(f.image()).toEqual({ type: "image" });
    expect(f.link()).toEqual({ type: "link" });
    expect(f.menu({ depth: 2 })).toEqual({ type: "menu", depth: 2 });
    expect(f.select({ options: [{ label: "A", value: "a" }] })).toEqual({
      type: "select",
      options: [{ label: "A", value: "a" }],
    });
    expect(f.list({ fields: { a: f.text() } })).toEqual({ type: "list", fields: { a: { type: "text" } } });
    expect(f.collectionQuery({ collection: "posts" })).toEqual({ type: "collectionQuery", collection: "posts" });
    expect(f.entry()).toEqual({ type: "entry" });
  });
});

describe("defaultValue", () => {
  it("uses the field default and clones it", () => {
    const items = [{ label: "a" }];
    const field = f.list({ fields: { label: f.text() }, default: items });
    const value = defaultValue(field) as typeof items;
    expect(value).toEqual(items);
    expect(value).not.toBe(items);
    value[0].label = "changed";
    expect(items[0].label).toBe("a");
  });

  it("has an empty value per type", () => {
    expect(defaultValue(f.text())).toBe("");
    expect(defaultValue(f.textarea())).toBe("");
    expect(defaultValue(f.richText())).toBe("");
    expect(defaultValue(f.date())).toBe("");
    expect(defaultValue(f.number())).toBe(0);
    expect(defaultValue(f.boolean())).toBe(false);
    expect(defaultValue(f.list({ fields: {} }))).toEqual([]);
    expect(defaultValue(f.menu())).toEqual([]);
    expect(defaultValue(f.image())).toBeNull();
    expect(defaultValue(f.link())).toBeNull();
    expect(defaultValue(f.entry())).toBeNull();
  });

  it("picks the first select option, or an empty string without options", () => {
    expect(defaultValue(f.select({ options: [{ label: "B", value: "b" }, { label: "C", value: "c" }] }))).toBe("b");
    expect(defaultValue({ type: "select", options: [] })).toBe("");
  });

  it("keeps falsy defaults", () => {
    expect(defaultValue(f.number({ default: 0 }))).toBe(0);
    expect(defaultValue(f.boolean({ default: false }))).toBe(false);
    expect(defaultValue(f.text({ default: "" }))).toBe("");
  });

  it("locks a collection query to its collection with a default limit", () => {
    expect(defaultValue(f.collectionQuery())).toBeNull();
    expect(defaultValue(f.collectionQuery({ collection: "posts" }))).toEqual({ collection: "posts", limit: 3 });
    expect(defaultValue(f.collectionQuery({ collection: "posts", defaultLimit: 6 }))).toEqual({ collection: "posts", limit: 6 });
  });

  it("defaultProps fills every field", () => {
    expect(defaultProps({ title: f.text({ default: "Hi" }), count: f.number(), on: f.boolean() })).toEqual({
      title: "Hi",
      count: 0,
      on: false,
    });
  });
});

describe("collectionFieldToField", () => {
  const base = { key: "k", label: "K", required: true, description: "help" };
  it("maps plain types", () => {
    for (const type of COLLECTION_FIELD_TYPES.filter((t) => t !== "select" && t !== "entry")) {
      expect(collectionFieldToField({ ...base, type } as CollectionField)).toEqual({
        type,
        label: "K",
        required: true,
        description: "help",
      });
    }
  });

  it("keeps select options (or an empty list) and entry collections", () => {
    expect(collectionFieldToField({ ...base, type: "select", options: [{ label: "A", value: "a" }] })).toMatchObject({
      type: "select",
      options: [{ label: "A", value: "a" }],
    });
    expect(collectionFieldToField({ ...base, type: "select" })).toMatchObject({ type: "select", options: [] });
    expect(collectionFieldToField({ ...base, type: "entry", collection: "authors" })).toMatchObject({
      type: "entry",
      collection: "authors",
    });
  });
});

describe("entry maps", () => {
  const fields: Pick<CollectionField, "key" | "type" | "archived">[] = [
    { key: "title", type: "text" },
    { key: "summary", type: "textarea" },
    { key: "body", type: "richText" },
    { key: "cover", type: "image" },
    { key: "old", type: "text", archived: true },
    { key: "date", type: "date" },
  ];

  it("uses the marketer's choice when it is compatible", () => {
    expect(entryMapFieldKey({ kind: "text" }, "summary", fields)).toBe("summary");
    expect(entryMapFieldKey({ kind: "image" }, "cover", fields)).toBe("cover");
  });

  it("drops an incompatible, archived or missing choice instead of falling back", () => {
    expect(entryMapFieldKey({ kind: "image", default: "cover" }, "title", fields)).toBeNull();
    expect(entryMapFieldKey({ kind: "text", default: "title" }, "old", fields)).toBeNull();
    expect(entryMapFieldKey({ kind: "text", default: "title" }, "gone", fields)).toBeNull();
  });

  it("treats an empty choice as 'show nothing'", () => {
    expect(entryMapFieldKey({ kind: "text", default: "title" }, "", fields)).toBeNull();
  });

  it("falls back to the first compatible default", () => {
    expect(entryMapFieldKey({ kind: "text", default: "title" }, undefined, fields)).toBe("title");
    expect(entryMapFieldKey({ kind: "text", default: ["missing", "old", "cover", "summary"] }, undefined, fields)).toBe("summary");
    expect(entryMapFieldKey({ kind: "date" }, undefined, fields)).toBeNull();
  });

  it("richText slots accept text-like fields", () => {
    expect(ENTRY_MAP_COMPATIBLE.richText).toEqual(expect.arrayContaining(["richText", "textarea", "text"]));
    expect(entryMapFieldKey({ kind: "richText" }, "title", fields)).toBe("title");
  });

  it("has an empty value per kind", () => {
    expect(entryMapEmpty("text")).toBe("");
    expect(entryMapEmpty("richText")).toBe("");
    expect(entryMapEmpty("date")).toBe("");
    expect(entryMapEmpty("image")).toBeNull();
    expect(entryMapEmpty("number")).toBeNull();
    expect(entryMapEmpty("boolean")).toBe(false);
  });
});

describe("template tokens", () => {
  const entry = {
    slug: "hello-world",
    url: "/blog/hello-world",
    data: { title: "Hello", views: 12, featured: true, cover: { url: "/x.png" }, category: "news", empty: null },
  };
  const fields: Pick<CollectionField, "key" | "type" | "options">[] = [
    { key: "title", type: "text" },
    { key: "views", type: "number" },
    { key: "featured", type: "boolean" },
    { key: "cover", type: "image" },
    { key: "category", type: "select", options: [{ label: "News", value: "news" }] },
    { key: "empty", type: "text" },
    { key: "summary", type: "textarea" },
  ];

  it("hasTokens detects {key} tokens only in strings", () => {
    expect(hasTokens("Latest: {title}")).toBe(true);
    expect(hasTokens("{$url}")).toBe(true);
    expect(hasTokens("no tokens")).toBe(false);
    expect(hasTokens("{ not a token }")).toBe(false);
    expect(hasTokens("{1abc}")).toBe(false);
    expect(hasTokens(42)).toBe(false);
    expect(hasTokens(null)).toBe(false);
  });

  it("hasTokens gives the same answer when called repeatedly (no shared regex state)", () => {
    for (let i = 0; i < 5; i++) expect(hasTokens("a {title} b")).toBe(true);
  });

  it("entryText turns values into text", () => {
    expect(entryText(entry, "title", fields)).toBe("Hello");
    expect(entryText(entry, "views", fields)).toBe("12");
    expect(entryText(entry, "featured", fields)).toBe("true");
    expect(entryText(entry, "cover", fields)).toBe("");
    expect(entryText(entry, "empty", fields)).toBe("");
    expect(entryText(entry, "category", fields)).toBe("News");
    expect(entryText(entry, ENTRY_SLUG, fields)).toBe("hello-world");
    expect(entryText(entry, ENTRY_URL, fields)).toBe("/blog/hello-world");
  });

  it("entryText: known field without a value is empty, unknown key is undefined", () => {
    expect(entryText(entry, "summary", fields)).toBe("");
    expect(entryText(entry, "nope", fields)).toBeUndefined();
    expect(entryText(null, "title", fields)).toBeUndefined();
    // Without a schema every key is "known".
    expect(entryText(entry, "nope")).toBe("");
  });

  it("entryText falls back to the stored value for a select value without an option", () => {
    expect(entryText({ ...entry, data: { category: "other" } }, "category", fields)).toBe("other");
  });

  it("entryText gives '' for a missing slug or url", () => {
    expect(entryText({ slug: null, url: null, data: {} }, ENTRY_SLUG)).toBe("");
    expect(entryText({ slug: null, url: null, data: {} }, ENTRY_URL)).toBe("");
  });

  it("interpolate replaces known tokens and keeps unknown ones", () => {
    expect(interpolate("Read {title} ({views} views) at {$url}", entry, fields)).toBe("Read Hello (12 views) at /blog/hello-world");
    expect(interpolate("{unknown} and {title}", entry, fields)).toBe("{unknown} and Hello");
    expect(interpolate("{summary}!", entry, fields)).toBe("!");
    expect(interpolate("x {title}", null, fields)).toBe("x {title}");
  });

  it("interpolate does not run replacement patterns from values", () => {
    const e = { slug: null, url: null, data: { title: "$& $1 $$" } };
    expect(interpolate("{title}", e)).toBe("$& $1 $$");
  });

  it("interpolate leaves HTML in values as plain text (React escapes it)", () => {
    const e = { slug: null, url: null, data: { title: "<script>x</script>" } };
    expect(interpolate("{title}", e)).toBe("<script>x</script>");
  });
});

describe("safeHref", () => {
  it.each([
    ["/about", "/about"],
    ["  /about  ", "/about"],
    ["https://example.com", "https://example.com"],
    ["mailto:a@b.c", "mailto:a@b.c"],
    ["tel:+31", "tel:+31"],
    ["#top", "#top"],
    ["javascript:alert(1)", "#"],
    ["JavaScript:alert(1)", "#"],
    [" javascript:alert(1)", "#"],
    ["java\nscript:alert(1)", "#"],
    ["java\tscript:alert(1)", "#"],
    ["\u0000javascript:alert(1)", "#"],
    ["data:text/html,<script>", "#"],
    ["vbscript:msgbox", "#"],
  ])("%j -> %j", (input, expected) => {
    expect(safeHref(input)).toBe(expected);
  });
});

describe("normalizeMenu", () => {
  it("returns [] for anything that is not an array", () => {
    expect(normalizeMenu(null)).toEqual([]);
    expect(normalizeMenu("x")).toEqual([]);
    expect(normalizeMenu({})).toEqual([]);
  });

  it("drops malformed items and fills missing parts", () => {
    expect(normalizeMenu([null, 3, "x", { label: 5, href: 7 }, { id: "a", label: "A", href: "/a", newTab: true }])).toEqual([
      { id: "0", label: "", href: "", children: [] },
      { id: "a", label: "A", href: "/a", newTab: true, children: [] },
    ]);
  });

  it("replaces unsafe URLs at every level", () => {
    const menu = normalizeMenu([{ id: "a", label: "A", href: "javascript:x", children: [{ id: "b", label: "B", href: "data:x" }] }]);
    expect(menu[0].href).toBe("#");
    expect(menu[0].children[0].href).toBe("#");
  });

  it("cuts the tree to the given depth (default 3)", () => {
    const deep = [{ id: "1", label: "1", href: "", children: [{ id: "2", label: "2", href: "", children: [{ id: "3", label: "3", href: "", children: [{ id: "4", label: "4", href: "" }] }] }] }];
    const three = normalizeMenu(deep);
    expect(MENU_DEFAULT_DEPTH).toBe(3);
    expect(three[0].children[0].children[0].children).toEqual([]);
    expect(normalizeMenu(deep, 1)[0].children).toEqual([]);
    expect(normalizeMenu(deep, 0)).toEqual([]);
  });

  it("omits newTab when it is falsy", () => {
    expect(normalizeMenu([{ id: "a", label: "A", href: "/", newTab: false }])[0]).not.toHaveProperty("newTab");
  });
});

describe("binding compatibility", () => {
  it("only lists collection field types that exist", () => {
    for (const types of Object.values(BIND_COMPATIBLE)) {
      for (const t of types!) expect(COLLECTION_FIELD_TYPES).toContain(t);
    }
    for (const types of Object.values(ENTRY_MAP_COMPATIBLE)) {
      for (const t of types) expect(COLLECTION_FIELD_TYPES).toContain(t);
    }
  });
});
