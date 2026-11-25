import type { Node } from "./config";

/** Where a node lives: in the page root list or in a slot of a parent node. */
export interface Location {
  parentId: string | null;
  slot: string | null;
  index: number;
}

export function newId(): string {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function walk(nodes: Node[], fn: (n: Node, loc: Location) => void, parentId: string | null = null, slot: string | null = null) {
  nodes.forEach((n, index) => {
    fn(n, { parentId, slot, index });
    for (const [s, children] of Object.entries(n.slots ?? {})) walk(children, fn, n.id, s);
  });
}

export function findNode(nodes: Node[], id: string): { node: Node; loc: Location } | null {
  let found: { node: Node; loc: Location } | null = null;
  walk(nodes, (n, loc) => {
    if (!found && n.id === id) found = { node: n, loc };
  });
  return found;
}

function listAt(nodes: Node[], parentId: string | null, slot: string | null): Node[] | null {
  if (parentId === null) return nodes;
  const hit = findNode(nodes, parentId);
  if (!hit || !slot) return null;
  hit.node.slots ??= {};
  hit.node.slots[slot] ??= [];
  return hit.node.slots[slot];
}

/** All functions below return a new tree; the input is not mutated. */
export function insertNode(nodes: Node[], node: Node, at: Location): Node[] {
  const next = structuredClone(nodes);
  const list = listAt(next, at.parentId, at.slot);
  if (!list) return nodes;
  list.splice(Math.max(0, Math.min(at.index, list.length)), 0, node);
  return next;
}

export function removeNode(nodes: Node[], id: string): Node[] {
  const next = structuredClone(nodes);
  const hit = findNode(next, id);
  if (!hit) return nodes;
  const list = listAt(next, hit.loc.parentId, hit.loc.slot)!;
  list.splice(hit.loc.index, 1);
  return next;
}

function contains(node: Node, id: string): boolean {
  let yes = false;
  walk([node], (n) => {
    if (n.id === id) yes = true;
  });
  return yes;
}

export function moveNode(nodes: Node[], id: string, to: Location): Node[] {
  const hit = findNode(nodes, id);
  if (!hit) return nodes;
  // A node cannot be moved into itself or its own children.
  if (to.parentId && contains(hit.node, to.parentId)) return nodes;
  let index = to.index;
  const sameList = hit.loc.parentId === to.parentId && hit.loc.slot === to.slot;
  if (sameList && hit.loc.index < index) index -= 1;
  const without = removeNode(nodes, id);
  return insertNode(without, structuredClone(hit.node), { ...to, index });
}

export function cloneWithNewIds(node: Node): Node {
  const copy = structuredClone(node);
  walk([copy], (n) => {
    n.id = newId();
  });
  return copy;
}

export function duplicateNode(nodes: Node[], id: string): { nodes: Node[]; newId: string | null } {
  const hit = findNode(nodes, id);
  if (!hit) return { nodes, newId: null };
  const copy = cloneWithNewIds(hit.node);
  return { nodes: insertNode(nodes, copy, { ...hit.loc, index: hit.loc.index + 1 }), newId: copy.id };
}

export function updateProps(nodes: Node[], id: string, props: Record<string, unknown>): Node[] {
  const next = structuredClone(nodes);
  const hit = findNode(next, id);
  if (!hit) return nodes;
  hit.node.props = { ...hit.node.props, ...props };
  return next;
}

/** Return a copy of the tree with resolved props merged in. */
export function mergeResolved(nodes: Node[], resolved: Record<string, Record<string, unknown>>): Node[] {
  return nodes.map((n) => ({
    ...n,
    props: resolved[n.id] ? { ...n.props, ...resolved[n.id] } : n.props,
    slots: n.slots
      ? Object.fromEntries(Object.entries(n.slots).map(([k, v]) => [k, mergeResolved(v, resolved)]))
      : undefined,
  }));
}
