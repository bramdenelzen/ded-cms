import { Fragment, type ReactNode } from "react";
import Markdown from "react-markdown";
import type { AnyComponentDefinition, Node } from "../shared/config";
import { defaultValue, normalizeMenu, type Field, type FieldMap } from "../shared/fields";
import { LAYOUT_OUTLET } from "../shared/config";

type AnyComponent = AnyComponentDefinition;

function isBind(v: unknown) {
  return !!v && typeof v === "object" && "$bind" in (v as object);
}

/** Make props safe to render: fill defaults for new fields, and placeholders for unresolved data. */
function prepareValue(field: Field, value: unknown): unknown {
  if (value === undefined) return defaultValue(field);
  if (isBind(value)) return field.type === "image" || field.type === "link" || field.type === "entry" ? null : "";
  if (field.type === "link" && value && typeof value === "object") {
    // A link whose label or href is bound to the entry, before the server has resolved it.
    const l = value as Record<string, unknown>;
    if (isBind(l.label) || isBind(l.href)) return { ...l, label: isBind(l.label) ? "" : l.label, href: isBind(l.href) ? "#" : l.href };
  }
  if (field.type === "menu") return normalizeMenu(value, field.depth);
  if (field.type === "collectionQuery") return Array.isArray(value) ? value : [];
  if (field.type === "entry") return value && typeof value === "object" && "data" in value ? value : null;
  if (field.type === "list") {
    if (!Array.isArray(value)) return [];
    return value.map((item) => {
      const out: Record<string, unknown> = { ...(item as object) };
      for (const [k, f] of Object.entries(field.fields as FieldMap)) out[k] = prepareValue(f, out[k]);
      return out;
    });
  }
  return value;
}

export function prepareProps(def: AnyComponent, props: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, field] of Object.entries(def.fields as FieldMap)) out[k] = prepareValue(field, props?.[k]);
  return out;
}

export interface EditHooks {
  /** Wraps every node so the editor can find, outline and drag it. */
  wrapNode: (node: Node, rendered: ReactNode) => ReactNode;
  /** Wraps a slot so the editor can drop into it (also when it is empty). */
  wrapSlot: (node: Node, slot: string, children: ReactNode, empty: boolean) => ReactNode;
  wrapRoot?: (children: ReactNode, empty: boolean) => ReactNode;
}

export interface RenderNodesProps {
  nodes: Node[];
  components: AnyComponent[] | Map<string, AnyComponent>;
  edit?: EditHooks;
  /** What fills the "page content" area of the site layout. */
  outlet?: ReactNode;
}

/**
 * Render a page tree. Works in Server Components (published site) and Client Components (live preview).
 */
export function RenderNodes({ nodes, components, edit, outlet }: RenderNodesProps) {
  const map = components instanceof Map ? components : new Map(components.map((c) => [c.name, c]));
  const renderList = (list: Node[]): ReactNode =>
    list.map((node) => {
      if (node.type === LAYOUT_OUTLET) {
        return <Fragment key={node.id}>{edit ? edit.wrapNode(node, outlet ?? null) : outlet}</Fragment>;
      }
      const def = map.get(node.type);
      if (!def) {
        const missing = edit ? (
          <div
            style={{
              padding: 16,
              border: "1px dashed var(--cms-color-border-strong)",
              color: "var(--cms-color-text-muted)",
              fontFamily: "var(--cms-font-sans)",
              fontSize: 14,
            }}
          >
            Unknown component “{node.type}”. It may have been removed from the code.
          </div>
        ) : null;
        return <Fragment key={node.id}>{edit ? edit.wrapNode(node, missing) : null}</Fragment>;
      }
      const slots: Record<string, ReactNode> = {};
      for (const slotName of Object.keys(def.slots ?? {})) {
        const children = node.slots?.[slotName] ?? [];
        const rendered = renderList(children);
        slots[slotName] = edit ? edit.wrapSlot(node, slotName, rendered, children.length === 0) : rendered;
      }
      const C = def.render as (p: any) => ReactNode;
      const element = <C {...prepareProps(def, node.props)} {...slots} />;
      return <Fragment key={node.id}>{edit ? edit.wrapNode(node, element) : element}</Fragment>;
    });
  const out = renderList(nodes);
  return <>{edit?.wrapRoot ? edit.wrapRoot(out, nodes.length === 0) : out}</>;
}

/** Render a richText field (Markdown). Raw HTML is not allowed, so content cannot inject scripts. */
export function RichText({ value, className }: { value: string | null | undefined; className?: string }) {
  if (!value) return null;
  return (
    <div className={className}>
      <Markdown>{value}</Markdown>
    </div>
  );
}
