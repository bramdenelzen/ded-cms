import { LAYOUT_OUTLET, type Node } from "../shared/config";
import type { MigrationOp } from "./index";

type TreeOp = Extract<MigrationOp, { kind: "renameComponent" | "renameProp" | "removeProp" | "renameSlot" | "transformProps" | "transformNodes" }>;
type EntryOp = Extract<MigrationOp, { kind: "renameField" | "removeField" | "transformEntries" }>;

const TREE_KINDS = new Set(["renameComponent", "renameProp", "removeProp", "renameSlot", "transformProps", "transformNodes"]);

export const isTreeOp = (op: MigrationOp): op is TreeOp => TREE_KINDS.has(op.kind);
export const isEntryOp = (op: MigrationOp): op is EntryOp => !TREE_KINDS.has(op.kind);

function isNode(v: unknown): v is Node {
  return !!v && typeof v === "object" && typeof (v as Node).id === "string" && typeof (v as Node).type === "string";
}

/** Apply one step to a list of nodes, depth first, parents before children. Mutates `nodes`. */
function applyOp(nodes: Node[], op: TreeOp): Node[] {
  const out: Node[] = [];
  for (const original of nodes) {
    let node: Node | null | undefined = original;
    if (node.type !== LAYOUT_OUTLET) {
      node.props ??= {};
      switch (op.kind) {
        case "renameComponent":
          if (node.type === op.from) node.type = op.to;
          break;
        case "renameProp":
          if (node.type === op.component && Object.hasOwn(node.props, op.from)) {
            node.props[op.to] = node.props[op.from];
            if (!op.keepOld) delete node.props[op.from];
          }
          break;
        case "removeProp":
          if (node.type === op.component) delete node.props[op.prop];
          break;
        case "renameSlot":
          if (node.type === op.component && node.slots && Object.hasOwn(node.slots, op.from)) {
            node.slots[op.to] = [...(node.slots[op.to] ?? []), ...(node.slots[op.from] ?? [])];
            delete node.slots[op.from];
          }
          break;
        case "transformProps":
          if (node.type === op.component) {
            const next = op.fn(structuredClone(node.props), structuredClone(node));
            if (!next || typeof next !== "object" || Array.isArray(next)) {
              throw new Error(`transformProps for "${op.component}" must return an object of props`);
            }
            node.props = next;
          }
          break;
        case "transformNodes": {
          node = op.fn(node);
          if (node && !isNode(node)) throw new Error("transformNodes must return a node (with id and type) or null");
          break;
        }
      }
    }
    if (!node) continue;
    if (node.slots) {
      for (const [slot, children] of Object.entries(node.slots)) {
        node.slots[slot] = Array.isArray(children) ? applyOp(children, op) : [];
      }
    }
    out.push(node);
  }
  return out;
}

/**
 * Apply the component steps of a migration to one page content (`{ nodes, seo }`). Pure: returns a
 * new object, and whether anything changed. Collection steps are ignored here.
 */
export function applyTreeOps<T extends { nodes: Node[] }>(content: T, ops: readonly MigrationOp[]): { content: T; changed: boolean } {
  const treeOps = ops.filter(isTreeOp);
  if (!treeOps.length || !content || !Array.isArray(content.nodes)) return { content, changed: false };
  const before = JSON.stringify(content.nodes);
  const next = structuredClone(content);
  for (const op of treeOps) next.nodes = applyOp(next.nodes, op);
  return { content: next, changed: JSON.stringify(next.nodes) !== before };
}
