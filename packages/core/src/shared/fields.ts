/**
 * Field definitions. The same field types are used in two places:
 * - by developers, in `defineComponent({ fields })` (code, fully typed)
 * - by marketers, in the collection builder (stored as JSON in Postgres)
 */

export interface BaseField {
  /** Label shown in the editor. Defaults to the field key in Title Case. */
  label?: string;
  /** Help text shown under the input. */
  description?: string;
  required?: boolean;
}

export interface TextField extends BaseField {
  type: "text";
  default?: string;
  placeholder?: string;
}
export interface TextareaField extends BaseField {
  type: "textarea";
  default?: string;
  placeholder?: string;
}
/** Markdown text. Render it with `<RichText value={...} />`. */
export interface RichTextField extends BaseField {
  type: "richText";
  default?: string;
}
export interface NumberField extends BaseField {
  type: "number";
  default?: number;
  min?: number;
  max?: number;
}
export interface BooleanField extends BaseField {
  type: "boolean";
  default?: boolean;
}
export interface DateField extends BaseField {
  type: "date";
  default?: string;
}
export interface SelectOption<V extends string = string> {
  label: string;
  value: V;
}
export interface SelectField<V extends string = string> extends BaseField {
  type: "select";
  options: readonly SelectOption<V>[];
  default?: V;
}
export interface ImageField extends BaseField {
  type: "image";
}
export interface LinkField extends BaseField {
  type: "link";
  default?: LinkValue;
}
export interface ListField<F extends FieldMap = FieldMap> extends BaseField {
  type: "list";
  fields: F;
  /** Key of a text field used as the row title in the editor. */
  itemLabel?: string;
  default?: InferFields<F>[];
}
/**
 * A navigation menu marketers build as a tree: each item has a label, an optional URL and sub-items.
 * `depth` is how many levels marketers can nest (default 3, so a menu with dropdowns that have their own dropdowns).
 */
export interface MenuField extends BaseField {
  type: "menu";
  depth?: number;
  default?: MenuItem[];
}
/**
 * What a component shows from each entry, e.g. a card's title, description and image.
 * The marketer picks which collection field fills each slot; the result arrives as `entry.fields`.
 */
export type EntryMapKind = "text" | "richText" | "date" | "image" | "number" | "boolean";
export interface EntryMapSlot {
  kind: EntryMapKind;
  label?: string;
  /** Collection field key(s) used when the marketer picked nothing; the first one that exists wins. */
  default?: string | readonly string[];
}
export type EntryMap = Record<string, EntryMapSlot>;

/** Which collection field types can fill a slot of each kind. */
export const ENTRY_MAP_COMPATIBLE: Record<EntryMapKind, readonly CollectionFieldType[]> = {
  text: ["text", "textarea", "select"],
  richText: ["richText", "textarea", "text"],
  date: ["date"],
  image: ["image"],
  number: ["number"],
  boolean: ["boolean"],
};

type EntryMapValue<K> = K extends "image" ? ImageValue | null : K extends "number" ? number | null : K extends "boolean" ? boolean : string;
export type InferEntryMap<M extends EntryMap> = { [K in keyof M]: EntryMapValue<M[K]["kind"]> };

/**
 * Lets a marketer pick a collection plus filter, sort and limit.
 * Resolves to an array of entries at render time.
 */
export interface CollectionQueryField<M extends EntryMap = EntryMap> extends BaseField {
  type: "collectionQuery";
  /** Lock the query to one collection slug. Leave empty to let the marketer pick. */
  collection?: string;
  defaultLimit?: number;
  /** Slots the marketer fills with collection fields; resolved into `entry.fields`. */
  map?: M;
}
/** Lets a marketer pick one entry. Resolves to the entry (or null). */
export interface EntryField<M extends EntryMap = EntryMap> extends BaseField {
  type: "entry";
  collection?: string;
  /** Slots the marketer fills with collection fields; resolved into `entry.fields`. */
  map?: M;
}

export type Field =
  | TextField
  | TextareaField
  | RichTextField
  | NumberField
  | BooleanField
  | DateField
  | SelectField
  | ImageField
  | LinkField
  | ListField<any>
  | MenuField
  | CollectionQueryField<any>
  | EntryField<any>;

export type FieldType = Field["type"];
export type FieldMap = Record<string, Field>;

/* ---------- Values ---------- */

export interface ImageValue {
  id: string;
  url: string;
  alt: string;
  width: number | null;
  height: number | null;
  /**
   * The marketer typed alt text for this placement. Without it the media library's alt text is
   * used (see `server/images.ts`).
   */
  customAlt?: boolean;
}

export interface LinkValue {
  href: string;
  label: string;
  newTab?: boolean;
}

/** One item of a menu field. `href` is "" for an item that only opens its sub-items. */
export interface MenuItem {
  id: string;
  label: string;
  href: string;
  newTab?: boolean;
  children: MenuItem[];
}

/** Default nesting depth of a menu field. */
export const MENU_DEFAULT_DEPTH = 3;

/**
 * An entry as components receive it. `data` follows the marketer-defined schema;
 * `fields` holds the slots of the field's `map`, filled from the fields the marketer picked.
 */
export interface Entry<D = Record<string, unknown>, F = Record<string, unknown>> {
  id: string;
  collection: string;
  slug: string | null;
  /** Public URL when the collection has its own pages, otherwise null. */
  url: string | null;
  data: D;
  fields: F;
  publishedAt: string | null;
}

/** The marketer's choice per map slot: a collection field key, or "" for nothing. */
export type EntryMapValueChoice = Record<string, string>;

export interface CollectionQueryValue {
  collection: string;
  filters?: { field: string; op: "eq" | "neq" | "contains"; value: string }[];
  sort?: { field: string; dir: "asc" | "desc" };
  limit?: number;
  map?: EntryMapValueChoice;
}

export interface EntryRefValue {
  collection: string;
  id: string;
  map?: EntryMapValueChoice;
}

/** Template pages can bind a prop to a field of the current entry. */
export interface BindValue {
  $bind: string;
}

type FieldValue<F> = F extends TextField | TextareaField | RichTextField | DateField
  ? string
  : F extends NumberField
    ? number
    : F extends BooleanField
      ? boolean
      : F extends SelectField<infer V>
        ? V
        : F extends ImageField
          ? ImageValue | null
          : F extends LinkField
            ? LinkValue | null
            : F extends MenuField
              ? MenuItem[]
              : F extends ListField<infer M>
              ? InferFields<M>[]
              : F extends CollectionQueryField<infer M>
                ? Entry<Record<string, unknown>, InferEntryMap<M>>[]
                : F extends EntryField<infer M>
                  ? Entry<Record<string, unknown>, InferEntryMap<M>> | null
                  : unknown;

/** The props a component receives, inferred from its fields. */
export type InferFields<M extends FieldMap> = { [K in keyof M]: FieldValue<M[K]> };

/* ---------- Builders ---------- */

/** Small helpers so field definitions read well and stay typed. */
export const f = {
  text: (o: Omit<TextField, "type"> = {}): TextField => ({ type: "text", ...o }),
  textarea: (o: Omit<TextareaField, "type"> = {}): TextareaField => ({ type: "textarea", ...o }),
  richText: (o: Omit<RichTextField, "type"> = {}): RichTextField => ({ type: "richText", ...o }),
  number: (o: Omit<NumberField, "type"> = {}): NumberField => ({ type: "number", ...o }),
  boolean: (o: Omit<BooleanField, "type"> = {}): BooleanField => ({ type: "boolean", ...o }),
  date: (o: Omit<DateField, "type"> = {}): DateField => ({ type: "date", ...o }),
  select: <const V extends string>(o: Omit<SelectField<V>, "type">): SelectField<V> => ({
    type: "select",
    ...o,
  }),
  image: (o: Omit<ImageField, "type"> = {}): ImageField => ({ type: "image", ...o }),
  link: (o: Omit<LinkField, "type"> = {}): LinkField => ({ type: "link", ...o }),
  list: <M extends FieldMap>(o: Omit<ListField<M>, "type">): ListField<M> => ({ type: "list", ...o }),
  menu: (o: Omit<MenuField, "type"> = {}): MenuField => ({ type: "menu", ...o }),
  collectionQuery: <const M extends EntryMap = {}>(o: Omit<CollectionQueryField<M>, "type"> = {}): CollectionQueryField<M> => ({
    type: "collectionQuery",
    ...o,
  }),
  entry: <const M extends EntryMap = {}>(o: Omit<EntryField<M>, "type"> = {}): EntryField<M> => ({ type: "entry", ...o }),
};

/** Field types a marketer can use in the collection builder. */
export const COLLECTION_FIELD_TYPES = [
  "text",
  "textarea",
  "richText",
  "number",
  "boolean",
  "date",
  "select",
  "image",
  "entry",
] as const;
export type CollectionFieldType = (typeof COLLECTION_FIELD_TYPES)[number];

/** A field stored in a collection schema (JSON). */
export type CollectionField = {
  key: string;
  label: string;
  type: CollectionFieldType;
  required?: boolean;
  description?: string;
  /** For select fields. */
  options?: SelectOption[];
  /** For entry fields: the referenced collection slug. */
  collection?: string;
  /** Archived fields are hidden from forms but their data is kept. */
  archived?: boolean;
  /**
   * Code collections only, text-like fields: stored encrypted (AES-256-GCM with
   * CMS_ENCRYPTION_KEY) and decrypted when read. Not searchable, filterable or sortable.
   */
  encrypted?: boolean;
};

export function titleCase(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
}

export function fieldLabel(key: string, field: { label?: string }): string {
  return field.label ?? titleCase(key);
}

/** Default value for a field when a component is first dropped on a page. */
export function defaultValue(field: Field): unknown {
  if ("default" in field && field.default !== undefined) return structuredClone(field.default);
  switch (field.type) {
    case "text":
    case "textarea":
    case "richText":
    case "date":
      return "";
    case "number":
      return 0;
    case "boolean":
      return false;
    case "select":
      return field.options[0]?.value ?? "";
    case "list":
    case "menu":
      return [];
    case "collectionQuery":
      return field.collection ? { collection: field.collection, limit: field.defaultLimit ?? 3 } : null;
    default:
      return null;
  }
}

export function defaultProps(fields: FieldMap): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, field] of Object.entries(fields)) out[k] = defaultValue(field);
  return out;
}

/** Convert a stored collection field to a regular Field so the same inputs can render it. */
export function collectionFieldToField(cf: CollectionField): Field {
  const base = { label: cf.label, required: cf.required, description: cf.description };
  switch (cf.type) {
    case "select":
      return { ...base, type: "select", options: cf.options ?? [] };
    case "entry":
      return { ...base, type: "entry", collection: cf.collection };
    default:
      return { ...base, type: cf.type } as Field;
  }
}

/**
 * Which collection field fills a map slot: the marketer's choice if it is still a compatible field,
 * else the first compatible default, else none (null).
 */
export function entryMapFieldKey(
  slot: EntryMapSlot,
  choice: string | undefined,
  fields: readonly Pick<CollectionField, "key" | "type" | "archived">[],
): string | null {
  const ok = (key: string) => fields.some((f) => f.key === key && !f.archived && ENTRY_MAP_COMPATIBLE[slot.kind].includes(f.type));
  if (choice !== undefined) return choice && ok(choice) ? choice : null;
  const defaults = slot.default === undefined ? [] : typeof slot.default === "string" ? [slot.default] : slot.default;
  return defaults.find(ok) ?? null;
}

/** The empty value of a map slot, used when no field is picked or the entry has no value. */
export function entryMapEmpty(kind: EntryMapKind): unknown {
  return kind === "image" || kind === "number" ? null : kind === "boolean" ? false : "";
}

/* ---------- Template bindings ---------- */

/**
 * Which collection field types a component field may be bound to with "Use entry field".
 * Field types that are missing here can't be bound as a whole (links bind per part, see LinkValue).
 */
export const BIND_COMPATIBLE: Partial<Record<FieldType, readonly CollectionFieldType[]>> = {
  text: ["text", "textarea", "select", "date", "number"],
  textarea: ["textarea", "text", "select"],
  richText: ["richText", "textarea", "text"],
  date: ["date"],
  number: ["number"],
  image: ["image"],
};

/** Pseudo fields every entry has: its slug and its page URL. */
export const ENTRY_SLUG = "slug";
export const ENTRY_URL = "$url";

/** `{fieldKey}` tokens in template text, e.g. "Latest: {title}". */
const TOKEN_RE = /\{([a-zA-Z$][a-zA-Z0-9_]*)\}/g;

export function hasTokens(text: unknown): text is string {
  return typeof text === "string" && text.includes("{") && new RegExp(TOKEN_RE.source).test(text);
}

/** The text form of one entry value for interpolation; "" for anything that isn't text-like. */
export function entryText(
  entry: { slug: string | null; url: string | null; data: Record<string, unknown> } | null | undefined,
  key: string,
  fields?: readonly Pick<CollectionField, "key" | "type" | "options">[],
): string | undefined {
  if (!entry) return undefined;
  if (key === ENTRY_SLUG) return entry.slug ?? "";
  if (key === ENTRY_URL) return entry.url ?? "";
  const field = fields?.find((f) => f.key === key);
  if (fields && !field && !(key in entry.data)) return undefined;
  const v = entry.data[key];
  if (typeof v === "string") return field?.type === "select" ? field.options?.find((o) => o.value === v)?.label ?? v : v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return "";
}

/**
 * Replace `{fieldKey}` tokens with the entry's values. Unknown keys are left as written, so text
 * with ordinary braces is untouched; known but empty fields become "". The result is plain text
 * (React escapes it when rendering), so no HTML can be injected through a field value.
 */
export function interpolate(
  text: string,
  entry: Parameters<typeof entryText>[0],
  fields?: Parameters<typeof entryText>[2],
): string {
  if (!entry) return text;
  return text.replace(TOKEN_RE, (whole, key: string) => entryText(entry, key, fields) ?? whole);
}

/**
 * The URL of an entry under its collection's base path. A base path of "/" puts entries at the
 * top level ("/studance"); any other base path ("/blog") puts them under it ("/blog/hello").
 */
export function entryPath(basePath: string, slug: string): string {
  return basePath === "/" ? `/${slug}` : `${basePath}/${slug}`;
}

/** Only let through hrefs that are relative or use a safe scheme. */
export function safeHref(href: string): string {
  const h = href.trim();
  return /^(javascript|data|vbscript):/i.test(h.replace(/[\s\u0000-\u001f]/g, "")) ? "#" : h;
}

/**
 * Clean a stored menu value for rendering: drop malformed items, cut it to `depth` levels,
 * and replace unsafe URLs. Always returns an array.
 */
export function normalizeMenu(value: unknown, depth: number = MENU_DEFAULT_DEPTH): MenuItem[] {
  if (!Array.isArray(value) || depth < 1) return [];
  return value
    .filter((i): i is Record<string, unknown> => !!i && typeof i === "object")
    .map((i, n) => ({
      id: typeof i.id === "string" ? i.id : String(n),
      label: typeof i.label === "string" ? i.label : "",
      href: typeof i.href === "string" ? safeHref(i.href) : "",
      ...(i.newTab ? { newTab: true } : {}),
      children: normalizeMenu(i.children, depth - 1),
    }));
}
