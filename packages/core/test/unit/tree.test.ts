import { describe, expect, it } from "vitest";
import type { Node } from "../../src/shared/config";
import {
  cloneWithNewIds,
  duplicateNode,
  findNode,
  insertNode,
  mergeResolved,
  moveNode,
  newId,
  removeNode,
  updateProps,
  walk,
} from "../../src/shared/tree";

const n = (id: string, slots?: Record<string, Node[]>, props: Record<string, unknown> = {}): Node => ({
  id,
  type: "box",
  props,
  ...(slots ? { slots } : {}),
});

/** root: a, b(content: c, d(inner: e)), f */
function tree(): Node[] {
  return [n("a"), n("b", { content: [n("c"), n("d", { inner: [n("e")] })] }), n("f")];
}

const ids = (nodes: Node[]) => {
  const out: string[] = [];
  walk(nodes, (x) => out.push(x.id));
  return out;
};

describe("newId", () => {
  it("is 16 hex chars and unique", () => {
    const set = new Set(Array.from({ length: 500 }, newId));
    expect(set.size).toBe(500);
    for (const id of set) expect(id).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("walk / findNode", () => {
  it("visits depth first with locations", () => {
    const seen: [string, string | null, string | null, number][] = [];
    walk(tree(), (x, loc) => seen.push([x.id, loc.parentId, loc.slot, loc.index]));
    expect(seen).toEqual([
      ["a", null, null, 0],
      ["b", null, null, 1],
      ["c", "b", "content", 0],
      ["d", "b", "content", 1],
      ["e", "d", "inner", 0],
      ["f", null, null, 2],
    ]);
  });

  it("finds nested nodes", () => {
    expect(findNode(tree(), "e")).toMatchObject({ node: { id: "e" }, loc: { parentId: "d", slot: "inner", index: 0 } });
    expect(findNode(tree(), "zzz")).toBeNull();
  });
});

describe("tree edits never mutate the input", () => {
  it("insertNode at root, in a slot, in a new slot, clamped", () => {
    const t = tree();
    const before = structuredClone(t);
    expect(ids(insertNode(t, n("x"), { parentId: null, slot: null, index: 1 }))).toEqual(["a", "x", "b", "c", "d", "e", "f"]);
    expect(ids(insertNode(t, n("x"), { parentId: "d", slot: "inner", index: 0 }))).toEqual(["a", "b", "c", "d", "x", "e", "f"]);
    expect(ids(insertNode(t, n("x"), { parentId: "a", slot: "new", index: 0 }))).toEqual(["a", "x", "b", "c", "d", "e", "f"]);
    expect(ids(insertNode(t, n("x"), { parentId: null, slot: null, index: 99 })).at(-1)).toBe("x");
    expect(ids(insertNode(t, n("x"), { parentId: null, slot: null, index: -5 }))[0]).toBe("x");
    expect(t).toEqual(before);
  });

  it("insertNode into a missing parent or without a slot returns the input", () => {
    const t = tree();
    expect(insertNode(t, n("x"), { parentId: "nope", slot: "content", index: 0 })).toBe(t);
    expect(insertNode(t, n("x"), { parentId: "b", slot: null, index: 0 })).toBe(t);
  });

  it("removeNode removes a subtree", () => {
    const t = tree();
    expect(ids(removeNode(t, "d"))).toEqual(["a", "b", "c", "f"]);
    expect(removeNode(t, "nope")).toBe(t);
    expect(ids(t)).toHaveLength(6);
  });

  it("moveNode down in the same list accounts for the removed slot", () => {
    // Dropping "a" at index 2 (between b and f) puts it right before f.
    expect(ids(moveNode(tree(), "a", { parentId: null, slot: null, index: 2 }))).toEqual(["b", "c", "d", "e", "a", "f"]);
    // Up in the same list.
    expect(ids(moveNode(tree(), "f", { parentId: null, slot: null, index: 0 }))).toEqual(["f", "a", "b", "c", "d", "e"]);
  });

  it("moveNode into another slot", () => {
    const moved = moveNode(tree(), "a", { parentId: "d", slot: "inner", index: 1 });
    expect(findNode(moved, "a")?.loc).toEqual({ parentId: "d", slot: "inner", index: 1 });
  });

  it("moveNode refuses to move a node into itself or its descendants", () => {
    const t = tree();
    expect(moveNode(t, "b", { parentId: "b", slot: "content", index: 0 })).toBe(t);
    expect(moveNode(t, "b", { parentId: "d", slot: "inner", index: 0 })).toBe(t);
    expect(moveNode(t, "nope", { parentId: null, slot: null, index: 0 })).toBe(t);
  });

  it("duplicateNode copies a subtree with fresh ids right after the original", () => {
    const t = tree();
    const { nodes, newId: id } = duplicateNode(t, "d");
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    const content = findNode(nodes, "b")!.node.slots!.content;
    expect(content.map((x) => x.id)).toEqual(["c", "d", id]);
    const copy = content[2];
    expect(copy.slots!.inner[0].id).not.toBe("e");
    expect(new Set(ids(nodes)).size).toBe(ids(nodes).length);
    expect(duplicateNode(t, "nope")).toEqual({ nodes: t, newId: null });
  });

  it("cloneWithNewIds gives every node a new id and keeps props", () => {
    const original = n("b", { content: [n("c", undefined, { x: 1 })] });
    const copy = cloneWithNewIds(original);
    expect(copy.id).not.toBe("b");
    expect(copy.slots!.content[0].id).not.toBe("c");
    expect(copy.slots!.content[0].props).toEqual({ x: 1 });
    expect(original.id).toBe("b");
  });

  it("updateProps merges props", () => {
    const t = [n("a", undefined, { a: 1, b: 2 })];
    const next = updateProps(t, "a", { b: 3, c: 4 });
    expect(next[0].props).toEqual({ a: 1, b: 3, c: 4 });
    expect(t[0].props).toEqual({ a: 1, b: 2 });
    expect(updateProps(t, "nope", {})).toBe(t);
  });
});

describe("mergeResolved", () => {
  it("merges resolved props into nested nodes and leaves others alone", () => {
    const t = [n("a", { s: [n("b", undefined, { q: "query", keep: 1 })] }, { title: "x" })];
    const merged = mergeResolved(t, { b: { q: [{ id: "e1" }] } });
    expect(merged[0].props).toBe(t[0].props);
    expect(merged[0].slots!.s[0].props).toEqual({ q: [{ id: "e1" }], keep: 1 });
    expect(t[0].slots!.s[0].props.q).toBe("query");
  });
});
