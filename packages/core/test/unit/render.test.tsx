import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defineComponent, LAYOUT_OUTLET, type Node } from "../../src/shared/config";
import { f } from "../../src/shared/fields";
import { prepareProps, RenderNodes, RichText, type EditHooks } from "../../src/render";

const heading = defineComponent({
  name: "heading",
  fields: { text: f.text({ default: "Default heading" }), level: f.number() },
  render: ({ text, level }) => <h2 data-level={level}>{text}</h2>,
});

const section = defineComponent({
  name: "section",
  fields: { tone: f.select({ options: [{ label: "Soft", value: "soft" }, { label: "Bold", value: "bold" }] }) },
  slots: { content: {}, aside: {} },
  render: ({ tone, content, aside }: { tone: string; content: ReactNode; aside: ReactNode }) => (
    <section className={tone}>
      <main>{content}</main>
      <aside>{aside}</aside>
    </section>
  ),
});

const components = [heading, section];
const html = (nodes: Node[], extra: Partial<Parameters<typeof RenderNodes>[0]> = {}) =>
  renderToStaticMarkup(<RenderNodes nodes={nodes} components={components} {...extra} />);

describe("RenderNodes", () => {
  it("renders components with their props", () => {
    expect(html([{ id: "1", type: "heading", props: { text: "Hello", level: 1 } }])).toBe('<h2 data-level="1">Hello</h2>');
  });

  it("fills defaults for props that are missing (fields added after the page was made)", () => {
    expect(html([{ id: "1", type: "heading", props: {} }])).toBe('<h2 data-level="0">Default heading</h2>');
  });

  it("renders slots as named props, in order", () => {
    const out = html([
      {
        id: "s",
        type: "section",
        props: { tone: "bold" },
        slots: {
          content: [
            { id: "1", type: "heading", props: { text: "A" } },
            { id: "2", type: "heading", props: { text: "B" } },
          ],
          aside: [{ id: "3", type: "heading", props: { text: "C" } }],
        },
      },
    ]);
    expect(out).toBe(
      '<section class="bold"><main><h2 data-level="0">A</h2><h2 data-level="0">B</h2></main><aside><h2 data-level="0">C</h2></aside></section>',
    );
  });

  it("uses the first select option as default and renders an empty slot as nothing", () => {
    expect(html([{ id: "s", type: "section", props: {} }])).toBe('<section class="soft"><main></main><aside></aside></section>');
  });

  it("ignores slot children for slots the component does not declare", () => {
    const out = html([{ id: "1", type: "heading", props: { text: "x" }, slots: { other: [{ id: "2", type: "heading", props: { text: "hidden" } }] } }]);
    expect(out).not.toContain("hidden");
  });

  it("renders nothing for unknown components on the live site", () => {
    expect(html([{ id: "1", type: "gone", props: {} }, { id: "2", type: "heading", props: { text: "ok" } }])).toBe(
      '<h2 data-level="0">ok</h2>',
    );
  });

  it("accepts a Map of components", () => {
    const out = renderToStaticMarkup(
      <RenderNodes nodes={[{ id: "1", type: "heading", props: { text: "M" } }]} components={new Map(components.map((c) => [c.name, c]))} />,
    );
    expect(out).toContain("M");
  });

  it("renders the layout outlet where the page goes", () => {
    const out = html(
      [
        { id: "h", type: "heading", props: { text: "Header" } },
        { id: "o", type: LAYOUT_OUTLET, props: {} },
        { id: "f", type: "heading", props: { text: "Footer" } },
      ],
      { outlet: <p>page</p> },
    );
    expect(out).toBe('<h2 data-level="0">Header</h2><p>page</p><h2 data-level="0">Footer</h2>');
  });

  it("escapes text props", () => {
    expect(html([{ id: "1", type: "heading", props: { text: "<img src=x onerror=alert(1)>" } }])).toContain("&lt;img");
  });

  describe("with edit hooks (editor canvas)", () => {
    const edit: EditHooks = {
      wrapNode: (node, rendered) => <div data-node={node.id}>{rendered}</div>,
      wrapSlot: (node, slot, children, empty) => (
        <div data-slot={`${node.id}.${slot}`} data-empty={String(empty)}>
          {children}
        </div>
      ),
      wrapRoot: (children, empty) => <div data-root={String(empty)}>{children}</div>,
    };

    it("wraps nodes, slots and root", () => {
      const out = html([{ id: "s", type: "section", props: {}, slots: { content: [{ id: "1", type: "heading", props: { text: "A" } }] } }], { edit });
      expect(out).toContain('data-root="false"');
      expect(out).toContain('data-node="s"');
      expect(out).toContain('data-slot="s.content" data-empty="false"');
      expect(out).toContain('data-slot="s.aside" data-empty="true"');
      expect(out).toContain('data-node="1"');
    });

    it("marks an empty page", () => {
      expect(html([], { edit })).toBe('<div data-root="true"></div>');
    });

    it("shows a placeholder for unknown components", () => {
      const out = html([{ id: "1", type: "gone", props: {} }], { edit });
      expect(out).toContain('data-node="1"');
      expect(out).toContain("Unknown component “gone”");
    });

    it("wraps the outlet so the editor can select it", () => {
      expect(html([{ id: "o", type: LAYOUT_OUTLET, props: {} }], { edit })).toBe('<div data-root="false"><div data-node="o"></div></div>');
    });
  });
});

describe("prepareProps", () => {
  const def = defineComponent({
    name: "kitchen-sink",
    fields: {
      title: f.text(),
      image: f.image(),
      link: f.link(),
      menu: f.menu({ depth: 1 }),
      posts: f.collectionQuery(),
      author: f.entry(),
      items: f.list({ fields: { label: f.text({ default: "Item" }), url: f.link() } }),
    },
    render: () => null,
  });

  it("replaces unresolved bindings with empty placeholders", () => {
    expect(prepareProps(def, { title: { $bind: "title" }, image: { $bind: "cover" }, link: { $bind: "x" }, author: { $bind: "a" } })).toMatchObject({
      title: "",
      image: null,
      link: null,
      author: null,
    });
  });

  it("keeps a link whose parts are bound safe to render", () => {
    expect(prepareProps(def, { link: { label: { $bind: "title" }, href: { $bind: "$url" } } }).link).toEqual({ label: "", href: "#" });
    expect(prepareProps(def, { link: { label: "Read", href: { $bind: "$url" } } }).link).toEqual({ label: "Read", href: "#" });
  });

  it("normalizes menus to the field depth", () => {
    const menu = prepareProps(def, { menu: [{ id: "a", label: "A", href: "javascript:x", children: [{ id: "b", label: "B", href: "/b" }] }] }).menu;
    expect(menu).toEqual([{ id: "a", label: "A", href: "#", children: [] }]);
  });

  it("gives queries and entries their resolved shape or an empty value", () => {
    expect(prepareProps(def, { posts: { collection: "posts", limit: 3 } }).posts).toEqual([]);
    expect(prepareProps(def, { posts: [{ id: "1" }] }).posts).toEqual([{ id: "1" }]);
    expect(prepareProps(def, { author: { collection: "people", id: "x" } }).author).toBeNull();
    expect(prepareProps(def, { author: { id: "x", data: {} } }).author).toEqual({ id: "x", data: {} });
  });

  it("prepares list items field by field", () => {
    expect(prepareProps(def, { items: "nope" }).items).toEqual([]);
    expect(prepareProps(def, { items: [{ extra: 1 }, { label: "B", url: { $bind: "x" } }] }).items).toEqual([
      { extra: 1, label: "Item", url: null },
      { label: "B", url: null },
    ]);
  });

  it("drops props that are not fields", () => {
    expect(prepareProps(def, { title: "x", stray: 1 })).not.toHaveProperty("stray");
  });

  it("handles missing props", () => {
    expect(prepareProps(def, undefined as never).title).toBe("");
  });
});

describe("RichText", () => {
  it("renders Markdown", () => {
    expect(renderToStaticMarkup(<RichText value={"# Title\n\nSome **bold** text"} className="prose" />)).toBe(
      '<div class="prose"><h1>Title</h1>\n<p>Some <strong>bold</strong> text</p></div>',
    );
  });

  it("does not render raw HTML", () => {
    const out = renderToStaticMarkup(<RichText value={'<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">'} />);
    expect(out).not.toContain("<script");
    expect(out).not.toContain("<img");
  });

  it("drops javascript: links", () => {
    const out = renderToStaticMarkup(<RichText value="[click](javascript:alert(1))" />);
    expect(out).not.toContain("javascript:");
  });

  it("renders nothing for empty values", () => {
    expect(renderToStaticMarkup(<RichText value="" />)).toBe("");
    expect(renderToStaticMarkup(<RichText value={null} />)).toBe("");
  });
});
