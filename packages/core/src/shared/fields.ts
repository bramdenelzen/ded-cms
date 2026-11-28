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
}

export interface LinkValue {
  href: string;
  label: string;
  newTab?: boolean;
}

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
