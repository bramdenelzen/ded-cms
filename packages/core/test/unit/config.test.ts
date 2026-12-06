import { describe, expect, it } from "vitest";
import { defineCollection, defineComponent, defineConfig, toAdminMeta, toComponentMeta } from "../../src/shared/config";
import { f } from "../../src/shared/fields";

const Noop = () => null;

describe("defineComponent", () => {
  it("returns the definition unchanged", () => {
    const def = { name: "hero", fields: { title: f.text() }, render: Noop };
    expect(defineComponent(def)).toBe(def);
  });

  it.each(["Hero", "hero_banner", "1hero", "-hero", "", "hero banner"])("rejects the non kebab-case name %j", (name) => {
    expect(() => defineComponent({ name, fields: {}, render: Noop })).toThrow(/kebab-case/);
  });

  it("accepts kebab-case names with digits", () => {
    expect(() => defineComponent({ name: "hero-2-col", fields: {}, render: Noop })).not.toThrow();
  });

  it("rejects a slot with the same name as a field", () => {
    expect(() =>
      defineComponent({ name: "section", fields: { content: f.text() }, slots: { content: {} }, render: Noop as never }),
    ).toThrow(/field and a slot both named "content"/);
  });
});

describe("defineCollection", () => {
  const fields = { name: { type: "text" as const }, message: { type: "textarea" as const } };

  it("allows encryption on text-like fields only", () => {
    expect(() => defineCollection({ slug: "m", name: "M", fields: { iban: { type: "text", encrypted: true } } })).not.toThrow();
    expect(() => defineCollection({ slug: "m", name: "M", fields: { age: { type: "number", encrypted: true } } })).toThrow(
      /"m.age" can't be encrypted/,
    );
  });

  it("accepts a valid inbox", () => {
    const def = { slug: "leads", name: "Leads", fields, admin: "inbox" as const, inbox: { title: "name", preview: "message" } };
    expect(defineCollection(def)).toBe(def);
  });

  it("rejects a non kebab-case slug", () => {
    expect(() => defineCollection({ slug: "Leads", name: "Leads", fields })).toThrow(/kebab-case/);
  });

  it("rejects a global inbox", () => {
    expect(() => defineCollection({ slug: "s", name: "S", kind: "global", admin: "inbox", fields })).toThrow(/global/);
  });

  it("rejects inbox options without admin: inbox", () => {
    expect(() => defineCollection({ slug: "s", name: "S", fields, inbox: {} })).toThrow(/no admin: "inbox"/);
  });

  it("rejects inbox options that name unknown fields", () => {
    expect(() => defineCollection({ slug: "s", name: "S", fields, admin: "inbox", inbox: { title: "email" } })).toThrow(/unknown field "email"/);
    expect(() => defineCollection({ slug: "s", name: "S", fields, admin: "inbox", inbox: { preview: "body" } })).toThrow(/unknown field "body"/);
  });
});

describe("defineConfig", () => {
  it("rejects duplicate component names", () => {
    const a = defineComponent({ name: "a", fields: {}, render: Noop });
    expect(() => defineConfig({ components: [a, a] })).toThrow(/duplicate component name "a"/);
    expect(defineConfig({ components: [a] }).components).toEqual([a]);
  });
});

describe("admin metadata", () => {
  const hero = defineComponent({
    name: "hero-banner",
    fields: { title: f.text() },
    examples: [{ name: "Default", props: { title: "Hi" } }],
    render: Noop,
  });

  it("fills defaults and drops the render function", () => {
    const meta = toComponentMeta(hero);
    expect(meta).toEqual({
      name: "hero-banner",
      label: "Hero banner",
      category: "General",
      description: undefined,
      fields: { title: { type: "text" } },
      slots: {},
      examples: [{ name: "Default", props: { title: "Hi" } }],
      allowIn: { root: true, slots: true },
    });
    expect(meta).not.toHaveProperty("render");
    expect(() => JSON.stringify(meta)).not.toThrow();
  });

  it("keeps explicit label, category and placement", () => {
    const c = defineComponent({ name: "card", label: "Card!", category: "Blog", fields: {}, allowIn: { root: false }, render: Noop });
    expect(toComponentMeta(c)).toMatchObject({ label: "Card!", category: "Blog", allowIn: { root: false, slots: true } });
  });

  it("toAdminMeta defaults the product name and lists inbox options of inbox collections only", () => {
    const Detail = () => null;
    const meta = toAdminMeta({
      components: [hero],
      admin: { logo: { light: "/l.svg" } },
      collections: [
        defineCollection({ slug: "leads", name: "Leads", admin: "inbox", inbox: { detail: Detail }, fields: { a: { type: "text" } } }),
        defineCollection({ slug: "bugs", name: "Bugs", admin: "inbox", fields: { a: { type: "text" } } }),
        defineCollection({ slug: "hidden", name: "Hidden", fields: { a: { type: "text" } } }),
      ],
    });
    expect(meta.admin).toEqual({ name: "ded-cms", logo: { light: "/l.svg" }, pages: [] });
    expect(meta.components.map((c) => c.name)).toEqual(["hero-banner"]);
    expect(Object.keys(meta.inboxes)).toEqual(["leads"]);
    expect(meta.inboxes.leads.detail).toBe(Detail);
  });

  it("lets apps white-label the name", () => {
    expect(toAdminMeta({ components: [], admin: { name: "Acme CMS" } }).admin.name).toBe("Acme CMS");
  });
});
