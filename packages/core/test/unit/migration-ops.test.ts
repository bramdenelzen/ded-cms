import { describe, expect, it } from "vitest";
import { applyTreeOps, collectOps, defineMigration, isMigration } from "../../src/migrations";
import { LAYOUT_OUTLET, defineConfig, type Node } from "../../src/shared/config";

const n = (id: string, type: string, props: Record<string, unknown> = {}, slots?: Record<string, Node[]>): Node => ({
  id,
  type,
  props,
  ...(slots ? { slots } : {}),
});

const tree = () => ({
  nodes: [
    n("a", "cta", { title: "Hi", tone: "dark" }),
    n("b", "section", { background: "soft" }, { content: [n("c", "cta", { title: "Nested" }), n("d", "section", {}, { content: [n("e", "cta", { title: "Deep" })] })] }),
    n("o", LAYOUT_OUTLET),
  ],
  seo: { title: "Home" },
});

const run = (up: Parameters<typeof collectOps>[0], content: { nodes: Node[]; seo: Record<string, unknown> } = tree()) =>
  applyTreeOps(content, collectOps(up));

describe("migration ops on page trees", () => {
  it("renames a component everywhere, at any depth, keeping props and slots", () => {
    const { content, changed } = run((m) => m.renameComponent("cta", "button"));
    expect(changed).toBe(true);
    expect(content.nodes[0]).toEqual(n("a", "button", { title: "Hi", tone: "dark" }));
    expect(content.nodes[1].slots!.content[0].type).toBe("button");
    expect(content.nodes[1].slots!.content[1].slots!.content[0].type).toBe("button");
    expect(content.seo).toEqual({ title: "Home" });
  });

  it("does not touch the input", () => {
    const input = tree();
    const copy = structuredClone(input);
    run((m) => m.renameComponent("cta", "button"), input);
    expect(input).toEqual(copy);
  });

  it("reports no change when nothing matches", () => {
    expect(run((m) => m.renameComponent("nope", "button")).changed).toBe(false);
    expect(run((m) => m.renameProp("cta", "missing", "x")).changed).toBe(false);
  });

  it("renames a prop only on its component, replacing a value already there", () => {
    const { content } = run((m) => m.renameProp("cta", "title", "tone"));
    expect(content.nodes[0].props).toEqual({ tone: "Hi" });
    expect(content.nodes[1].props).toEqual({ background: "soft" });
    expect(content.nodes[1].slots!.content[0].props).toEqual({ tone: "Nested" });
  });

  it("keeps the old prop with keepOld", () => {
    const { content } = run((m) => m.renameProp("cta", "title", "label", { keepOld: true }));
    expect(content.nodes[0].props).toEqual({ title: "Hi", label: "Hi", tone: "dark" });
  });

  it("removes a prop", () => {
    expect(run((m) => m.removeProp("cta", "tone")).content.nodes[0].props).toEqual({ title: "Hi" });
  });

  it("renames a slot, appending to children already in the new slot", () => {
    const content = { nodes: [n("s", "section", {}, { content: [n("x", "cta")], body: [n("y", "cta")] })], seo: {} };
    const out = run((m) => m.renameSlot("section", "content", "body"), content).content;
    expect(Object.keys(out.nodes[0].slots!)).toEqual(["body"]);
    expect(out.nodes[0].slots!.body.map((c) => c.id)).toEqual(["y", "x"]);
  });

  it("transforms props with a copy, and checks the result", () => {
    const { content } = run((m) =>
      m.transformProps("cta", (p, node) => {
        p.mutated = true;
        return { label: String(p.title ?? "").toUpperCase(), from: node.id };
      }),
    );
    expect(content.nodes[0].props).toEqual({ label: "HI", from: "a" });
    expect(content.nodes[1].slots!.content[1].slots!.content[0].props).toEqual({ label: "DEEP", from: "e" });
    expect(() => run((m) => m.transformProps("cta", () => null as never))).toThrow(/must return an object/);
  });

  it("transforms or removes nodes, parents first, and never passes the layout outlet", () => {
    const seen: string[] = [];
    const { content } = run((m) =>
      m.transformNodes((node) => {
        seen.push(node.id);
        if (node.id === "d") return null;
        return { ...node, props: { ...node.props, seen: true } };
      }),
    );
    expect(seen).toEqual(["a", "b", "c", "d"]);
    expect(content.nodes[1].slots!.content.map((c) => c.id)).toEqual(["c"]);
    expect(content.nodes[2]).toEqual(n("o", LAYOUT_OUTLET));
  });

  it("applies steps in order", () => {
    const { content } = run((m) => {
      m.renameComponent("cta", "button");
      m.renameProp("button", "title", "label");
    });
    expect(content.nodes[0]).toEqual(n("a", "button", { label: "Hi", tone: "dark" }));
  });

  it("ignores collection steps", () => {
    expect(run((m) => m.renameField("leads", "a", "b")).changed).toBe(false);
  });

  it("validates names and functions", () => {
    expect(() => collectOps((m) => m.renameComponent("Bad Name", "x"))).toThrow(/invalid component name/);
    expect(() => collectOps((m) => m.renameProp("cta", "", "x"))).toThrow(/invalid prop/);
    expect(() => collectOps((m) => m.renameField("leads", "a b", "c"))).toThrow(/invalid field key/);
    expect(() => collectOps((m) => m.transformProps("cta", "x" as never))).toThrow(/needs a function/);
  });
});

describe("defineMigration and the config", () => {
  it("marks migrations and requires up()", () => {
    const m = defineMigration({ up() {} });
    expect(isMigration(m)).toBe(true);
    expect(isMigration({ up() {} })).toBe(false);
    expect(() => defineMigration({} as never)).toThrow(/up\(m\)/);
  });

  it("checks migration ids in the config", () => {
    const m = defineMigration({ up() {} });
    expect(() => defineConfig({ components: [], migrations: { "20261202-221530-ok": m } })).not.toThrow();
    expect(() => defineConfig({ components: [], migrations: { "rename-cta": m } })).toThrow(/not a migration/);
    expect(() => defineConfig({ components: [], migrations: { "20261202-221530-ok": { up() {} } as never } })).toThrow(/not a migration/);
  });
});
