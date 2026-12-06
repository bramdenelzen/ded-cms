import type { ComponentType, ReactNode } from "react";
import type { ColorToken } from "./theme";
import type { FieldMap, InferFields, CollectionField, Field } from "./fields";
import { fieldLabel, titleCase } from "./fields";
import type { MigrationMap } from "../migrations";
import { toAdminPageMeta, validateAdminPages, type AdminPageDefinition, type AdminPageMeta } from "./admin-pages";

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

/**
 * The node in the site layout where each page's own content is rendered.
 * It is built in (not a component), sits at the root of the layout, and there is exactly one.
 */
export const LAYOUT_OUTLET = "$content";

export interface PageContent {
  nodes: Node[];
  seo: SeoData;
  /**
   * Admin only, never stored: the content version (last applied content migration) the editor
   * loaded. Sent back on save so a save from before a deploy can be migrated.
   */
  v?: number;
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

/**
 * The props a component receives: one prop per field, plus one ReactNode prop per slot
 * (a slot named "content" arrives as the `content` prop).
 */
export type ComponentProps<F extends FieldMap, S extends string = never> = InferFields<F> & Record<S, ReactNode>;

export interface ComponentDefinition<F extends FieldMap = FieldMap, S extends string = string> {
  /** Unique, stable identifier. Stored in page data: rename it only with a migration (`m.renameComponent`). */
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

/** A component definition with its specific types erased, as stored in the config. */
export interface AnyComponentDefinition {
  name: string;
  label?: string;
  category?: string;
  description?: string;
  fields: FieldMap;
  slots?: Record<string, SlotDefinition>;
  examples?: ComponentExample<any>[];
  allowIn?: { root?: boolean; slots?: boolean };
  render: (props: any) => ReactNode;
}

/**
 * Register a component with the CMS.
 *
 * ```tsx
 * // components/cms/hero/definition.ts
 * import { Hero } from "./component";
 * export const hero = defineComponent({
 *   name: "hero",
 *   fields: { title: f.text({ required: true }) },
 *   render: Hero,
 * });
 * ```
 */
export function defineComponent<F extends FieldMap, S extends string = never>(
  def: Omit<ComponentDefinition<F, S>, "render"> & {
    /** Your React component. Its props must match the fields (and slots) above. */
    render: (props: NoInfer<ComponentProps<F, S>>) => ReactNode;
  },
): AnyComponentDefinition {
  if (!/^[a-z][a-z0-9-]*$/.test(def.name)) {
    throw new Error(`ded-cms: component name "${def.name}" must be kebab-case (a-z, 0-9, -)`);
  }
  for (const slot of Object.keys(def.slots ?? {})) {
    if (slot in def.fields) {
      throw new Error(`ded-cms: component "${def.name}" has a field and a slot both named "${slot}"`);
    }
  }
  return def as AnyComponentDefinition;
}

/* ---------- Collections defined in code ---------- */

export interface CodeCollectionDefinition {
  slug: string;
  name: string;
  /** "global" is a single document (site settings), "collection" holds many entries. */
  kind?: "collection" | "global";
  fields: Record<string, Omit<CollectionField, "key" | "label"> & { label?: string }>;
  /**
   * How the admin shows this collection. "hidden" (default): not at all.
   * "inbox": a read-only inbox for marketers (newest first, unread markers, delete), for
   * form submissions and other data the site writes. The schema stays in code.
   */
  admin?: "hidden" | "inbox";
  /** How the inbox shows entries. Only for `admin: "inbox"`. */
  inbox?: InboxOptions;
}

/** Props of a custom inbox detail view (see `InboxOptions.detail`). */
export interface InboxDetailProps {
  entry: { id: string; data: Record<string, unknown>; createdAt: string; readAt: string | null };
  /** The collection's fields, in order, as the admin knows them. */
  fields: CollectionField[];
  collection: { slug: string; name: string };
}

export interface InboxOptions {
  /** Field key shown as each message's title in the list. Default: the first field. */
  title?: string;
  /** Field key shown as the one-line preview in the list. Default: the first textarea or rich text field. */
  preview?: string;
  /**
   * Your own view of one message, rendered below the core header (title, date, Mark unread,
   * Delete). Must be a client component: export it from a "use client" file. Build it with
   * `InboxFields`, `InboxField`, `InboxActions` and `Button` from
   * "@bramdenelzen/ded-cms/inbox". Default: every field as plain text.
   * Entry data is input from strangers: never render it as raw HTML.
   */
  detail?: ComponentType<InboxDetailProps>;
}

/**
 * A collection owned by developers. It is stored in Postgres like any other collection,
 * hidden from the admin panel unless `admin: "inbox"`. Use it for data the site logic
 * depends on (form submissions, redirects, feature flags).
 */
/** Field types whose values are plain strings, so they can be stored encrypted. */
const ENCRYPTABLE: readonly string[] = ["text", "textarea", "richText"];

export function defineCollection(def: CodeCollectionDefinition): CodeCollectionDefinition {
  if (!/^[a-z][a-z0-9-]*$/.test(def.slug)) {
    throw new Error(`ded-cms: collection slug "${def.slug}" must be kebab-case`);
  }
  if (def.admin === "inbox" && def.kind === "global") {
    throw new Error(`ded-cms: collection "${def.slug}" is a global and can't be an inbox`);
  }
  for (const [key, f] of Object.entries(def.fields)) {
    if (f.encrypted && !ENCRYPTABLE.includes(f.type)) {
      throw new Error(`ded-cms: field "${def.slug}.${key}" can't be encrypted: only ${ENCRYPTABLE.join(", ")} fields can`);
    }
  }
  if (def.inbox) {
    if (def.admin !== "inbox") {
      throw new Error(`ded-cms: collection "${def.slug}" has inbox options but no admin: "inbox"`);
    }
    for (const key of [def.inbox.title, def.inbox.preview]) {
      if (key && !(key in def.fields)) {
        throw new Error(`ded-cms: inbox of "${def.slug}" refers to unknown field "${key}"`);
      }
    }
  }
  return def;
}

/* ---------- Config ---------- */

export interface AdminTheme {
  /** Accent used for primary buttons and selection. Default black. Same as `colors.brand`. */
  brand?: string;
  /** Text on the brand colour. Same as `colors["brand-foreground"]`. */
  brandForeground?: string;
  /** Corner radius of buttons, inputs and cards (--cms-radius). */
  radius?: string;
  /** Font family name for the admin (--cms-font-sans). The app has to load the font itself. */
  font?: string;
  /**
   * Any colour token, by name without the "--cms-color-" prefix, e.g. `{ surface: "#111", "text-muted": "#999" }`.
   * Applies on top of the light or dark set chosen by `mode`. See COLOR_TOKENS for the full list.
   */
  colors?: Partial<Record<ColorToken, string>>;
  /**
   * "dark" switches the admin's neutral colours (backgrounds, borders, text) to a dark set,
   * for brands whose own site is dark. Brand, radius and font still apply. Default "light".
   */
  mode?: "light" | "dark";
}

export interface AdminConfig {
  /** Product name shown in the admin (white-label). Default "ded-cms". */
  name?: string;
  logo?: { light: string; dark?: string };
  favicon?: string;
  theme?: AdminTheme;
  login?: { tagline?: string };
  /**
   * Pages the developer adds to the admin panel, rendered inside the admin with its sidebar.
   * Core checks the session and role on the server before a page's code runs.
   * See "Custom admin pages" in AGENTS.md.
   */
  pages?: AdminPageDefinition[];
}

export interface CmsConfig {
  components: AnyComponentDefinition[];
  collections?: CodeCollectionDefinition[];
  admin?: AdminConfig;
  /** Public base URL of the site, used for absolute links in SEO tags. */
  siteUrl?: string;
  /**
   * Content migrations: `import { migrations } from "./migrations"` (the folder's generated
   * index). `ded-cms migrate` runs them in the build; the app uses the list to update a page that a
   * marketer saves from an editor opened before the deploy, and to warn when one didn't run.
   */
  migrations?: MigrationMap;
}

export function defineConfig(config: CmsConfig): CmsConfig {
  const seen = new Set<string>();
  for (const c of config.components) {
    if (seen.has(c.name)) throw new Error(`ded-cms: duplicate component name "${c.name}"`);
    seen.add(c.name);
  }
  validateAdminPages(config.admin?.pages);
  for (const [id, m] of Object.entries(config.migrations ?? {})) {
    if (!/^\d{8}-\d{6}-[a-z0-9][a-z0-9-]*$/.test(id) || (m as { __dedMigration?: unknown })?.__dedMigration !== true) {
      throw new Error(`ded-cms: migrations["${id}"] is not a migration made with defineMigration in migrations/<timestamp>-<name>.ts`);
    }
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
  admin: Required<Pick<AdminConfig, "name">> & Omit<AdminConfig, "pages"> & { pages: AdminPageMeta[] };
  components: ComponentMeta[];
  /** Inbox options per code collection slug. `detail` travels as a client component reference. */
  inboxes: Record<string, InboxOptions>;
}

export function toComponentMeta(c: AnyComponentDefinition): ComponentMeta {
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
    // Page loaders are server functions; the browser only gets the rest of each page.
    admin: { name: "ded-cms", ...config.admin, pages: toAdminPageMeta(config.admin?.pages) },
    components: config.components.map(toComponentMeta),
    inboxes: Object.fromEntries(
      (config.collections ?? []).filter((c) => c.admin === "inbox" && c.inbox).map((c) => [c.slug, c.inbox!]),
    ),
  };
}

export { fieldLabel };
