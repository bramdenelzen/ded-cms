import type { Node } from "./config";
import type { Location } from "./tree";

/** Messages from the editor (parent window) to the preview iframe. */
export type ToPreview =
  | {
      type: "ded:tree";
      nodes: Node[];
      resolved: Record<string, Record<string, unknown>>;
      selectedId: string | null;
    }
  | { type: "ded:select"; id: string | null }
  /** Admin design tokens the canvas overlay uses, read from the admin document (see CANVAS_TOKENS). */
  | { type: "ded:theme"; vars: Record<string, string> }
  /**
   * How much the editor scales the preview down to fit its canvas (1 = not scaled). The overlay
   * grows its outlines and labels by 1/scale so they keep their on-screen size.
   */
  | { type: "ded:zoom"; scale: number };

/** Messages from the preview iframe to the editor. */
export type FromPreview =
  | { type: "ded:ready" }
  | { type: "ded:select"; id: string | null }
  | { type: "ded:drop"; item: DragItem; to: Location }
  | { type: "ded:key"; key: string; meta: boolean; shift: boolean };

export type DragItem = { kind: "new"; component: string } | { kind: "move"; id: string };

export const DRAG_NEW = "application/x-ded-new";
export const DRAG_MOVE = "application/x-ded-move";
