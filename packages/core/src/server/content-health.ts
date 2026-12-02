/**
 * Finds stored content that the code no longer knows: components, props and slots that were
 * renamed or removed without a migration, and stored fields of code collections that no longer
 * exist. Shown to admins in the admin ("Content health") and logged by `next dev`.
 */
import { LAYOUT_OUTLET, type CmsConfig, type Node, type PageContent } from "../shared/config";
import { walk } from "../shared/tree";
import { sql } from "./db";
import { appliedMigrations } from "./content-migrations";

export interface PageRef {
  id: string;
  title: string;
  path: string | null;
  isLayout: boolean;
  template: string | null;
}

export interface ContentHealth {
  /** Migrations in the code that have not run on this database (the build skipped `ded-cms migrate`). */
  pendingMigrations: string[];
  /** Placed components whose name is not in the code. They render nothing on the site. */
  unknownComponents: { component: string; instances: number; pages: PageRef[] }[];
  /** Stored props that no field of the component reads. Harmless, but often a rename without a migration. */
  unknownProps: { component: string; prop: string; instances: number; pages: PageRef[] }[];
  /** Slots with components in them that the component no longer declares. Their contents don't render. */
  unknownSlots: { component: string; slot: string; instances: number; pages: PageRef[] }[];
  /** Stored values of code collection fields that are no longer in the config. */
  unknownFields: { collection: string; field: string; entries: number }[];
  /** Whether nothing needs attention. */
  ok: boolean;
}

type Bucket = { instances: number; pages: Map<string, PageRef> };

function add(map: Map<string, Bucket>, key: string, page: PageRef) {
  const b = map.get(key) ?? { instances: 0, pages: new Map() };
  b.instances++;
  b.pages.set(page.id, page);
  map.set(key, b);
}

export async function contentHealth(config: CmsConfig): Promise<ContentHealth> {
  const components = new Map(config.components.map((c) => [c.name, c]));
  const unknownComponents = new Map<string, Bucket>();
  const unknownProps = new Map<string, Bucket>();
  const unknownSlots = new Map<string, Bucket>();

  const rows = await sql()`
    select p.id, p.title, p.path, p.is_layout, p.draft, p.published, c.slug as template_slug
    from cms_pages p left join cms_collections c on c.id = p.template_for`;
  for (const r of rows) {
    const page: PageRef = { id: r.id, title: r.title, path: r.path, isLayout: !!r.is_layout, template: r.template_slug ?? null };
    // Count each instance once even when draft and published both hold it.
    const seen = new Set<string>();
    for (const content of [r.draft, r.published] as (PageContent | null)[]) {
      if (!content || !Array.isArray(content.nodes)) continue;
      walk(content.nodes, (n: Node) => {
        if (n.type === LAYOUT_OUTLET || seen.has(n.id)) return;
        seen.add(n.id);
        const def = components.get(n.type);
        if (!def) return add(unknownComponents, n.type, page);
        for (const prop of Object.keys(n.props ?? {})) {
          if (!(prop in def.fields)) add(unknownProps, `${n.type}\u0000${prop}`, page);
        }
        for (const [slot, children] of Object.entries(n.slots ?? {})) {
          if (children?.length && !(slot in (def.slots ?? {}))) add(unknownSlots, `${n.type}\u0000${slot}`, page);
        }
      });
    }
  }

  const unknownFields: ContentHealth["unknownFields"] = [];
  for (const c of config.collections ?? []) {
    const known = Object.keys(c.fields);
    const found = await sql()<{ key: string; n: number }[]>`
      select k.key, count(distinct e.id)::int as n
      from cms_entries e
      join cms_collections c on c.id = e.collection_id and c.slug = ${c.slug} and c.source = 'code'
      cross join lateral (
        select jsonb_object_keys(e.data) as key
        union select jsonb_object_keys(coalesce(e.published_data, '{}'::jsonb))
      ) k
      where not (k.key = any(${known}))
      group by k.key order by k.key`;
    for (const f of found) unknownFields.push({ collection: c.slug, field: f.key, entries: f.n });
  }

  const done = new Set((await appliedMigrations(sql())).map((m) => m.id));
  const pendingMigrations = Object.keys(config.migrations ?? {}).filter((id) => !done.has(id)).sort();

  const list = (map: Map<string, Bucket>) =>
    [...map].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, b]) => ({ key: key.split("\u0000"), instances: b.instances, pages: [...b.pages.values()] }));
  const health: ContentHealth = {
    pendingMigrations,
    unknownComponents: list(unknownComponents).map(({ key, ...b }) => ({ component: key[0], ...b })),
    unknownProps: list(unknownProps).map(({ key, ...b }) => ({ component: key[0], prop: key[1], ...b })),
    unknownSlots: list(unknownSlots).map(({ key, ...b }) => ({ component: key[0], slot: key[1], ...b })),
    unknownFields,
    ok: false,
  };
  health.ok =
    !health.pendingMigrations.length &&
    !health.unknownComponents.length &&
    !health.unknownProps.length &&
    !health.unknownSlots.length &&
    !health.unknownFields.length;
  return health;
}

/** One line per problem, for the dev server log. */
export function describeHealth(h: ContentHealth): string[] {
  const where = (pages: PageRef[]) =>
    pages
      .slice(0, 3)
      .map((p) => (p.isLayout ? "site layout" : p.template ? `${p.template} template` : (p.path ?? p.title)))
      .join(", ") + (pages.length > 3 ? ` and ${pages.length - 3} more` : "");
  return [
    ...h.pendingMigrations.map((id) => `migration ${id} has not run on this database`),
    ...h.unknownComponents.map((c) => `component "${c.component}" is not in the code (${c.instances}× on ${where(c.pages)})`),
    ...h.unknownSlots.map((s) => `slot "${s.component}.${s.slot}" is not in the code (${s.instances}× on ${where(s.pages)})`),
    ...h.unknownProps.map((p) => `prop "${p.component}.${p.prop}" is not a field anymore (${p.instances}× on ${where(p.pages)})`),
    ...h.unknownFields.map((f) => `field "${f.collection}.${f.field}" is not in the config (${f.entries} entries)`),
  ];
}
