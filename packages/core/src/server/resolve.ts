import type { ComponentMeta, Node } from "../shared/config";
import type { CollectionQueryValue, Entry, EntryRefValue, Field, FieldMap } from "../shared/fields";
import { findEntryById, queryEntries } from "./collections";
import { walk } from "../shared/tree";

export interface ResolveContext {
  draft: boolean;
  /** The current entry on a collection template page. */
  entry?: Entry | null;
}

function isBind(v: unknown): v is { $bind: string } {
  return !!v && typeof v === "object" && typeof (v as any).$bind === "string";
}

/** Does this field (or a nested list field) need server data? */
function needsResolve(field: Field, value: unknown): boolean {
  if (isBind(value)) return true;
  if (field.type === "collectionQuery" || field.type === "entry") return true;
  if (field.type === "list" && Array.isArray(value)) {
    return value.some((item) =>
      Object.entries(field.fields as FieldMap).some(([k, f]) => needsResolve(f, (item as any)?.[k])),
    );
  }
  return false;
}

async function resolveValue(field: Field, value: unknown, ctx: ResolveContext): Promise<unknown> {
  if (isBind(value)) {
    const bound = ctx.entry?.data?.[value.$bind];
    if (bound !== undefined) return bound;
    if (value.$bind === "slug") return ctx.entry?.slug ?? null;
    return field.type === "image" || field.type === "link" || field.type === "entry" ? null : "";
  }
  switch (field.type) {
    case "collectionQuery": {
      const q = value as CollectionQueryValue | null;
      if (!q?.collection) return [];
      return queryEntries(q, { draft: ctx.draft });
    }
    case "entry": {
      const ref = value as EntryRefValue | null;
      if (!ref?.collection || !ref.id) return null;
      return findEntryById(ref.collection, ref.id, { draft: ctx.draft });
    }
    case "list": {
      if (!Array.isArray(value)) return [];
      return Promise.all(
        value.map(async (item) => {
          const out: Record<string, unknown> = { ...(item as object) };
          for (const [k, f] of Object.entries(field.fields as FieldMap)) {
            if (needsResolve(f, out[k])) out[k] = await resolveValue(f, out[k], ctx);
          }
          return out;
        }),
      );
    }
    default:
      return value;
  }
}

/**
 * Resolve collection queries, entry references and template bindings.
 * Returns only the props that changed, keyed by node id, so the preview can merge
 * them into its live tree without waiting on the server for plain text edits.
 */
export async function resolveProps(
  nodes: Node[],
  components: Map<string, ComponentMeta>,
  ctx: ResolveContext,
): Promise<Record<string, Record<string, unknown>>> {
  const jobs: Promise<void>[] = [];
  const out: Record<string, Record<string, unknown>> = {};
  walk(nodes, (node) => {
    const meta = components.get(node.type);
    if (!meta) return;
    for (const [key, field] of Object.entries(meta.fields)) {
      const value = node.props?.[key];
      if (!needsResolve(field, value)) continue;
      jobs.push(
        resolveValue(field, value, ctx).then((v) => {
          (out[node.id] ??= {})[key] = v;
        }),
      );
    }
  });
  await Promise.all(jobs);
  return out;
}

export { mergeResolved } from "../shared/tree";
