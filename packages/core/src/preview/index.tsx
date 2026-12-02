"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AnyComponentDefinition, Node } from "../shared/config";
import { findNode, mergeResolved, type Location } from "../shared/tree";
import { DRAG_MOVE, DRAG_NEW, type DragItem, type FromPreview, type ToPreview } from "../shared/protocol";
import { RenderNodes, type EditHooks } from "../render";
import { titleCase } from "../shared/fields";

type AnyComponent = AnyComponentDefinition;

/** Overlay colours come from the admin theme (sent as "ded:theme"), never from the site. */
const ACCENT = "var(--cms-color-selection)";

function post(msg: FromPreview) {
  window.parent?.postMessage(msg, window.location.origin);
}

/** Union of the boxes of an element's children (wrappers use display: contents). */
function boxOf(el: Element | null): DOMRect | null {
  if (!el) return null;
  let top = Infinity,
    left = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  const visit = (e: Element) => {
    const style = getComputedStyle(e);
    if (style.display === "contents") {
      Array.from(e.children).forEach(visit);
      return;
    }
    const r = e.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return;
    top = Math.min(top, r.top);
    left = Math.min(left, r.left);
    right = Math.max(right, r.right);
    bottom = Math.max(bottom, r.bottom);
  };
  visit(el);
  if (top === Infinity) return null;
  return new DOMRect(left, top, right - left, bottom - top);
}

function nodeEl(id: string | null) {
  return id ? document.querySelector(`[data-ded-node="${CSS.escape(id)}"]`) : null;
}

/**
 * The preview surface. Mount it on `/cms-preview` inside your site layout so components get the site's CSS.
 *
 * - `?component=hero&example=0` renders a single component example (used for gallery thumbnails).
 * - no params: an editable page canvas controlled by the admin editor via postMessage.
 */
export function PreviewRoot({ components }: { components: AnyComponent[] }) {
  const map = useMemo(() => new Map(components.map((c) => [c.name, c])), [components]);
  const [params, setParams] = useState<URLSearchParams | null>(null);
  useEffect(() => setParams(new URLSearchParams(window.location.search)), []);
  if (!params) return null;
  const name = params.get("component");
  if (name) {
    const def = map.get(name);
    if (!def) return <p style={{ fontFamily: "var(--cms-font-sans)", padding: 16 }}>Unknown component “{name}”</p>;
    const ex = def.examples?.[Number(params.get("example") ?? 0)];
    const node: Node = { id: "example", type: name, props: (ex?.props ?? {}) as Record<string, unknown> };
    return <RenderNodes nodes={[node]} components={map} edit={thumbnailHooks} />;
  }
  return <EditCanvas components={map} />;
}

/** Stands in for each page's own content while marketers edit the site layout. */
function OutletPlaceholder() {
  return (
  <div style={{ ...emptyStyle, minHeight: 240, margin: "24px auto", maxWidth: 1120, flexDirection: "column", gap: 4 }}>
    <strong>Page content</strong>
    <span>Each page's own components appear here.</span>
  </div>
  );
}

/** Gallery thumbnails: show empty slots as placeholders so layout components aren't blank. */
const thumbnailHooks: EditHooks = {
  wrapNode: (_node, rendered) => rendered,
  wrapSlot: (_node, slot, children, empty) =>
    empty ? <div style={{ ...emptyStyle, minHeight: 120 }}>{titleCase(slot)}</div> : children,
};

function EditCanvas({ components }: { components: Map<string, AnyComponent> }) {
  const [nodes, setNodes] = useState<Node[]>([]);
  const [resolved, setResolved] = useState<Record<string, Record<string, unknown>>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ to: Location; line: { x: number; y: number; w: number } | null; box: DOMRect | null } | null>(null);
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;

  // Receive the tree from the editor.
  useEffect(() => {
    const onMsg = (e: MessageEvent<ToPreview>) => {
      if (e.origin !== window.location.origin || !e.data?.type) return;
      if (e.data.type === "ded:tree") {
        setNodes(e.data.nodes);
        setResolved(e.data.resolved);
        setSelectedId(e.data.selectedId);
      } else if (e.data.type === "ded:theme") {
        for (const [name, value] of Object.entries(e.data.vars)) {
          if (name.startsWith("--cms-")) document.documentElement.style.setProperty(name, value);
        }
      } else if (e.data.type === "ded:zoom") {
        const scale = e.data.scale > 0 ? e.data.scale : 1;
        document.documentElement.style.setProperty(CHROME_SCALE, String(1 / scale));
      } else if (e.data.type === "ded:select") {
        setSelectedId(e.data.id);
        nodeEl(e.data.id)?.firstElementChild?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    };
    window.addEventListener("message", onMsg);
    post({ type: "ded:ready" });
    return () => window.removeEventListener("message", onMsg);
  }, []);

  // Clicks select components instead of following links or submitting forms.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element).closest?.("[data-ded-node]");
      if ((e.target as Element).closest?.("[data-ded-chrome]")) return;
      e.preventDefault();
      e.stopPropagation();
      const id = el?.getAttribute("data-ded-node") ?? null;
      setSelectedId(id);
      post({ type: "ded:select", id });
    };
    const onSubmit = (e: Event) => e.preventDefault();
    const onMove = (e: MouseEvent) => {
      const el = (e.target as Element).closest?.("[data-ded-node]");
      setHoverId(el?.getAttribute("data-ded-node") ?? null);
    };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
      if (["Delete", "Backspace", "Escape", "z", "y", "d", "ArrowUp", "ArrowDown"].includes(e.key)) {
        e.preventDefault();
        post({ type: "ded:key", key: e.key, meta: e.metaKey || e.ctrlKey, shift: e.shiftKey });
      }
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    document.addEventListener("mousemove", onMove);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const targetFor = useCallback((e: DragEvent): typeof drop => {
    const t = e.target as Element;
    const empty = t.closest?.("[data-ded-empty]");
    if (empty) {
      const [parentId, slot] = (empty.getAttribute("data-ded-empty") ?? "").split("|");
      return {
        to: { parentId: parentId || null, slot: slot || null, index: 0 },
        line: null,
        box: empty.getBoundingClientRect(),
      };
    }
    const el = t.closest?.("[data-ded-node]");
    const list = nodesRef.current;
    if (el) {
      const id = el.getAttribute("data-ded-node")!;
      const hit = findNode(list, id);
      const r = boxOf(el);
      if (hit && r) {
        const before = e.clientY < r.top + r.height / 2;
        return {
          to: { ...hit.loc, index: hit.loc.index + (before ? 0 : 1) },
          line: { x: r.left, y: before ? r.top : r.bottom, w: r.width },
          box: null,
        };
      }
    }
    const last = list.length ? boxOf(nodeEl(list[list.length - 1].id)) : null;
    return {
      to: { parentId: null, slot: null, index: list.length },
      line: last ? { x: last.left, y: last.bottom, w: last.width } : null,
      box: null,
    };
  }, []);

  // Drag and drop: from the editor's gallery (another document) or by the handle of a selected component.
  useEffect(() => {
    const accepts = (e: DragEvent) => {
      const types = Array.from(e.dataTransfer?.types ?? []);
      return types.includes(DRAG_NEW) || types.includes(DRAG_MOVE);
    };
    const onOver = (e: DragEvent) => {
      if (!accepts(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = Array.from(e.dataTransfer.types).includes(DRAG_MOVE) ? "move" : "copy";
      setDrop(targetFor(e));
    };
    const onLeave = (e: DragEvent) => {
      if (!e.relatedTarget) setDrop(null);
    };
    const onDrop = (e: DragEvent) => {
      if (!accepts(e)) return;
      e.preventDefault();
      const target = targetFor(e);
      setDrop(null);
      if (!target) return;
      const name = e.dataTransfer!.getData(DRAG_NEW);
      const moveId = e.dataTransfer!.getData(DRAG_MOVE);
      const item: DragItem | null = name ? { kind: "new", component: name } : moveId ? { kind: "move", id: moveId } : null;
      if (item) post({ type: "ded:drop", item, to: target.to });
    };
    const onEnd = () => setDrop(null);
    document.addEventListener("dragover", onOver);
    document.addEventListener("dragleave", onLeave);
    document.addEventListener("drop", onDrop);
    document.addEventListener("dragend", onEnd);
    return () => {
      document.removeEventListener("dragover", onOver);
      document.removeEventListener("dragleave", onLeave);
      document.removeEventListener("drop", onDrop);
      document.removeEventListener("dragend", onEnd);
    };
  }, [targetFor]);

  const shown = useMemo(() => mergeResolved(nodes, resolved), [nodes, resolved]);

  const hooks: EditHooks = useMemo(
    () => ({
      wrapNode: (node, rendered) => (
        <div data-ded-node={node.id} style={{ display: "contents" }}>
          {rendered}
        </div>
      ),
      wrapSlot: (node, slot, children, empty) =>
        empty ? (
          <div data-ded-empty={`${node.id}|${slot}`} style={emptyStyle}>
            Drop components here
          </div>
        ) : (
          <div style={{ display: "contents" }}>{children}</div>
        ),
      wrapRoot: (children, empty) =>
        empty ? (
          <div data-ded-empty="|" style={{ ...emptyStyle, margin: 24, minHeight: 240 }}>
            Drag a component from the left panel onto the page
          </div>
        ) : (
          children
        ),
    }),
    [],
  );

  const page = useMemo(
    () => <RenderNodes nodes={shown} components={components} edit={hooks} outlet={<OutletPlaceholder />} />,
    [shown, components, hooks],
  );
  const selNode = selectedId ? findNode(nodes, selectedId)?.node ?? null : null;

  return (
    <>
      {page}
      <Chrome selNode={selNode} label={selNode ? components.get(selNode.type)?.label ?? titleCase(selNode.type) : ""} hoverId={hoverId} drop={drop} />
    </>
  );
}

/** Outlines, the drag handle and the drop indicator. Re-measures every frame without re-rendering the page. */
function Chrome({
  selNode,
  label,
  hoverId,
  drop,
}: {
  selNode: Node | null;
  label: string;
  hoverId: string | null;
  drop: { line: { x: number; y: number; w: number } | null; box: DOMRect | null } | null;
}) {
  const [boxes, setBoxes] = useState<{ sel: DOMRect | null; hov: DOMRect | null }>({ sel: null, hov: null });
  const selId = selNode?.id ?? null;
  useEffect(() => {
    let raf = 0;
    let last = "";
    const tick = () => {
      const sel = boxOf(nodeEl(selId));
      const hov = hoverId && hoverId !== selId ? boxOf(nodeEl(hoverId)) : null;
      const key = JSON.stringify([sel, hov]);
      if (key !== last) {
        last = key;
        setBoxes({ sel, hov });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [selId, hoverId]);
  const selBox = boxes.sel;
  const hovBox = boxes.hov;

  return (
    <>
      <div data-ded-chrome style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 2147483000 }}>
        {hovBox && <Outline box={hovBox} dashed />}
        {selBox && selNode && (
          <>
            <Outline box={selBox} />
            <div
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(DRAG_MOVE, selNode.id);
                e.dataTransfer.effectAllowed = "move";
              }}
              title="Drag to move"
              style={{
                position: "fixed",
                left: selBox.left,
                top: `max(0px, ${selBox.top}px - ${px(24)})`,
                height: px(24),
                padding: `0 ${px(8)}`,
                display: "flex",
                alignItems: "center",
                gap: px(6),
                background: ACCENT,
                color: "var(--cms-color-selection-foreground)",
                font: `500 ${px(12)}/1 var(--cms-font-sans)`,
                borderRadius: `${px(4)} ${px(4)} 0 0`,
                cursor: "grab",
                pointerEvents: "auto",
                userSelect: "none",
              }}
            >
              <span aria-hidden>⠿</span>
              {label}
            </div>
          </>
        )}
        {drop?.line && (
          <div
            style={{
              position: "fixed",
              left: drop.line.x,
              top: `calc(${drop.line.y}px - ${px(2)})`,
              width: drop.line.w,
              height: px(4),
              background: ACCENT,
              borderRadius: px(2),
            }}
          />
        )}
        {drop?.box && <Outline box={drop.box} fill />}
      </div>
    </>
  );
}

function Outline({ box, dashed, fill }: { box: DOMRect; dashed?: boolean; fill?: boolean }): ReactNode {
  return (
    <div
      style={{
        position: "fixed",
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        outline: `${px(2)} ${dashed ? "dashed" : "solid"} ${ACCENT}`,
        outlineOffset: `calc(${px(1)} * -1)`,
        background: fill ? "color-mix(in srgb, var(--cms-color-selection) 8%, transparent)" : undefined,
      }}
    />
  );
}

/**
 * The editor may scale this whole document down to fit a desktop-width preview into its canvas
 * ("ded:zoom"). Overlay sizes go through px() so outlines and labels keep their on-screen size.
 */
const CHROME_SCALE = "--cms-canvas-chrome-scale";
const px = (n: number) => `calc(${n}px * var(${CHROME_SCALE}, 1))`;

const emptyStyle: React.CSSProperties = {
  minHeight: 96,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  border: `${px(2)} dashed var(--cms-color-border-strong)`,
  borderRadius: px(8),
  color: "var(--cms-color-text-muted)",
  font: `${px(14)} var(--cms-font-sans)`,
  background: "color-mix(in srgb, var(--cms-color-surface-muted) 60%, transparent)",
};
