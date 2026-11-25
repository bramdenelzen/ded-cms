import type { ReactNode } from "react";
import type { FieldMap, InferFields, CollectionField, Field } from "./fields";
import { fieldLabel, titleCase } from "./fields";

/* ---------- Page tree ---------- */

/** One component instance on a page. */
export interface Node {
  id: string;
  /** The component `name`. */
  type: string;
  props: Record<string, unknown>;
  /** Child nodes per slot name, for components that declare slots. */
  slots?: Record<string, Node[]>;
}

export interface SeoData {
  title?: string;
  description?: string;
  image?: { id: string; url: string } | null;
  noIndex?: boolean;
}

export interface PageContent {
  nodes: Node[];
  seo: SeoData;
}

/* ---------- Components ---------- */

export interface SlotDefinition {
  label?: string;
  /** Component names allowed in this slot. Omit to allow all. */
  allow?: string[];
}

export interface ComponentExample<P> {
  name: string;
  props: Partial<P>;
}

export type ComponentProps<F extends FieldMap, S extends string = never> = InferFields<F> & {
  /** Rendered children for each slot. Place them anywhere in your markup. */
  slots: Record<S, ReactNode>;
};

export interface ComponentDefinition<F extends FieldMap = FieldMap, S extends string = string> {
  /** Unique, stable identifier. Stored in page data: never rename it after launch. */
  name: string;
  label?: string;
  /** Groups the component in the gallery, e.g. "Hero", "Content", "Blog". */
  category?: string;
  description?: string;
  fields: F;
  slots?: Record<S, SlotDefinition>;
  /** Preview examples shown in the gallery, like Storybook stories. The first one is the default. */
  examples?: ComponentExample<InferFields<F>>[];
  /** Restrict where the component may be placed. */
  allowIn?: { root?: boolean; slots?: boolean };
  /** The React component. Must work in both Server and Client Components (no server-only APIs). */
  render(props: ComponentProps<F, S>): ReactNode;
}

/**
 * Register a component with the CMS.
 *
 * ```tsx
 * export const Hero = defineComponent({
 *   name: "hero",
 *   fields: { title: f.text({ required: true }) },
 *   render: ({ title }) => <h1>{title}</h1>,
 * });
 * ```
 */
export function defineComponent<F extends FieldMap, S extends string = never>(
  def: ComponentDefinition<F, S>,
): ComponentDefinition<F, S> {
  if (!/^[a-z][a-z0-9-]*$/.test(def.name)) {
    throw new Error(`ded-cms: component name "${def.name}" must be kebab-case (a-z, 0-9, -)`);
  }
  return def;
}

/* ---------- Collections defined in code ---------- */

export interface CodeCollectionDefinition {
  slug: string;
  name: string;
  /** "global" is a single document (site settings), "collection" holds many entries. */
  kind?: "collection" | "global";
  fields: Record<string, Omit<CollectionField, "key" | "label"> & { label?: string }>;
}

/**
 * A collection owned by developers. It is stored in Postgres like any other collection,
 * but hidden from the admin panel. Use it for data the site logic depends on
 * (form submissions, redirects, feature flags).
 */
export function defineCollection(def: CodeCollectionDefinition): CodeCollectionDefinition {
  if (!/^[a-z][a-z0-9-]*$/.test(def.slug)) {
    throw new Error(`ded-cms: collection slug "${def.slug}" must be kebab-case`);
  }
  return def;
}

/* ---------- Config ---------- */

export interface AdminTheme {
  /** Accent used for primary buttons and selection. Default black. */
  brand?: string;
  brandForeground?: string;
  radius?: string;
  font?: string;
}

export interface AdminConfig {
  /** Product name shown in the admin (white-label). Default "ded-cms". */
  name?: string;
  logo?: { light: string; dark?: string };
  favicon?: string;
  theme?: AdminTheme;
  login?: { tagline?: string };
}

export interface CmsConfig {
  components: ComponentDefinition<any, any>[];
  collections?: CodeCollectionDefinition[];
  admin?: AdminConfig;
  /** Public base URL of the site, used for absolute links in SEO tags. */
  siteUrl?: string;
}

export function defineConfig(config: CmsConfig): CmsConfig {
  const seen = new Set<string>();
  for (const c of config.components) {
    if (seen.has(c.name)) throw new Error(`ded-cms: duplicate component name "${c.name}"`);
    seen.add(c.name);
  }
  return config;
}

/* ---------- Serializable metadata for the admin (no render functions) ---------- */

export interface ComponentMeta {
  name: string;
  label: string;
  category: string;
  description?: string;
  fields: Record<string, Field>;
  slots: Record<string, SlotDefinition>;
  examples: { name: string; props: Record<string, unknown> }[];
  allowIn: { root: boolean; slots: boolean };
}

export interface AdminMeta {
  admin: Required<Pick<AdminConfig, "name">> & AdminConfig;
  components: ComponentMeta[];
}

export function toComponentMeta(c: ComponentDefinition<any, any>): ComponentMeta {
  return {
    name: c.name,
    label: c.label ?? titleCase(c.name),
    category: c.category ?? "General",
    description: c.description,
    fields: c.fields,
    slots: c.slots ?? {},
    examples: (c.examples ?? []).map((e: ComponentExample<unknown>) => ({
      name: e.name,
      props: e.props as Record<string, unknown>,
    })),
    allowIn: { root: c.allowIn?.root ?? true, slots: c.allowIn?.slots ?? true },
  };
}

export function toAdminMeta(config: CmsConfig): AdminMeta {
  return {
    admin: { name: "ded-cms", ...config.admin },
    components: config.components.map(toComponentMeta),
  };
}

export { fieldLabel };
