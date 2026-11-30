import type { ComponentMeta, Node } from "../shared/config";
import type { CollectionQueryValue, Entry, EntryMap, EntryMapValueChoice, EntryRefValue, Field, FieldMap } from "../shared/fields";
import { entryMapEmpty, entryMapFieldKey, entryText, hasTokens, interpolate, safeHref, type CollectionField, type LinkValue } from "../shared/fields";
import { directReader, type Reader } from "./cache";
import { liveImage } from "./images";
import { walk } from "../shared/tree";

export interface ResolveContext {
  draft: boolean;
  /** The current entry on a collection template page. */
  entry?: Entry | null;
  /** Schema of the entry's collection (filled in by resolveProps). */
  fields?: CollectionField[];
  /** Where collection data comes from: cached reads on the live site, direct reads for drafts (the default). */
  read?: Reader;
}

function reader(ctx: ResolveContext): Reader {
  return ctx.read ?? directReader(ctx.draft);
}

const TEXT_TYPES = new Set(["text", "textarea", "richText"]);

function isBind(v: unknown): v is { $bind: string } {
  return !!v && typeof v === "object" && typeof (v as any).$bind === "string";
}

/** Does this field (or a nested list field) need server data? */
function needsResolve(field: Field, value: unknown, ctx: ResolveContext): boolean {
  if (isBind(value)) return true;
  if (field.type === "collectionQuery" || field.type === "entry") return true;
  // Images are read live from the media library (current file and alt text).
  if (field.type === "image" && value != null) return true;
  if (ctx.entry && TEXT_TYPES.has(field.type) && hasTokens(value)) return true;
  if (field.type === "link" && value && typeof value === "object") {
    const l = value as Record<string, unknown>;
    return isBind(l.label) || isBind(l.href) || (!!ctx.entry && (hasTokens(l.label) || hasTokens(l.href)));
  }
  if (field.type === "list" && Array.isArray(value)) {
    return value.some((item) =>
      Object.entries(field.fields as FieldMap).some(([k, f]) => needsResolve(f, (item as any)?.[k], ctx)),
    );
  }
  return false;
}

/** A text-like part (a text prop, a link label or href): bound to one entry field, or text with {tokens}. */
function resolveText(value: unknown, ctx: ResolveContext): string {
  if (isBind(value)) return entryText(ctx.entry, value.$bind, ctx.fields) ?? "";
  if (typeof value !== "string") return "";
  return interpolate(value, ctx.entry, ctx.fields);
}

/** The value of a whole-field binding, checked against the type the component expects. */
function boundValue(field: Field, key: string, ctx: ResolveContext): unknown {
  const v = ctx.entry?.data?.[key];
  switch (field.type) {
    case "image":
      return v && typeof v === "object" && typeof (v as any).url === "string" ? v : null;
    case "number":
      return typeof v === "number" ? v : null;
    case "date":
      return typeof v === "string" ? v : "";
    case "link": // older pages bound a whole link; collections have no link type, so accept only link-shaped data
      return v && typeof v === "object" && typeof (v as any).href === "string" ? { ...(v as LinkValue), href: safeHref((v as LinkValue).href) } : null;
    case "entry":
      return null;
    default:
      return entryText(ctx.entry, key, ctx.fields) ?? "";
  }
}

async function resolveValue(field: Field, value: unknown, ctx: ResolveContext): Promise<unknown> {
  if (isBind(value)) {
    const bound = boundValue(field, value.$bind, ctx);
    return field.type === "image" ? liveImage(bound, (id) => reader(ctx).getMedia(id)) : bound;
  }
  if (TEXT_TYPES.has(field.type) && typeof value === "string") return interpolate(value, ctx.entry, ctx.fields);
  switch (field.type) {
    case "image":
      return liveImage(value, (id) => reader(ctx).getMedia(id));
    case "link": {
      if (!value || typeof value !== "object") return value;
      const l = value as LinkValue & Record<string, unknown>;
      const href = safeHref(resolveText(l.href, ctx));
      return { ...l, label: resolveText(l.label, ctx), href };
    }
    case "collectionQuery": {
      const q = value as CollectionQueryValue | null;
      if (!q?.collection) return [];
      return applyMap(await reader(ctx).queryEntries(q), q.collection, field.map, q.map, ctx);
    }
    case "entry": {
      const ref = value as EntryRefValue | null;
      if (!ref?.collection || !ref.id) return null;
      const entry = await reader(ctx).findEntryById(ref.collection, ref.id);
      return entry ? (await applyMap([entry], ref.collection, field.map, ref.map, ctx))[0] : null;
    }
    case "list": {
      if (!Array.isArray(value)) return [];
      return Promise.all(
        value.map(async (item) => {
          const out: Record<string, unknown> = { ...(item as object) };
          for (const [k, f] of Object.entries(field.fields as FieldMap)) {
            if (needsResolve(f, out[k], ctx)) out[k] = await resolveValue(f, out[k], ctx);
          }
          return out;
        }),
      );
    }
    default:
      return value;
  }
}

/** Fill `entry.fields` with the collection fields the marketer picked for each slot of the field's map. */
async function applyMap(
  entries: Entry[],
  collection: string,
  map: EntryMap | undefined,
  choice: EntryMapValueChoice | undefined,
  ctx: ResolveContext,
): Promise<Entry[]> {
  if (!map || entries.length === 0) return entries;
  const c = await reader(ctx).getCollection(collection);
  const keys = Object.entries(map).map(([slot, def]) => [slot, def, entryMapFieldKey(def, choice?.[slot], c?.fields ?? [])] as const);
  return entries.map((e) => ({
    ...e,
    fields: Object.fromEntries(keys.map(([slot, def, key]) => [slot, (key ? e.data[key] : undefined) ?? entryMapEmpty(def.kind)])),
  }));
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
  if (ctx.entry && !ctx.fields) {
    const c = await reader(ctx).getCollection(ctx.entry.collection);
    ctx = { ...ctx, fields: c?.fields };
  }
  const jobs: Promise<void>[] = [];
  const out: Record<string, Record<string, unknown>> = {};
  walk(nodes, (node) => {
    const meta = components.get(node.type);
    if (!meta) return;
    for (const [key, field] of Object.entries(meta.fields)) {
      const value = node.props?.[key];
      if (!needsResolve(field, value, ctx)) continue;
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
