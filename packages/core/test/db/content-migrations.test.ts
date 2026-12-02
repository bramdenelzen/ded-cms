import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { defineMigration, type Migration } from "../../src/migrations";
import { MIGRATION_LOCK, sql } from "../../src/server/db";
import * as cols from "../../src/server/collections";
import * as pages from "../../src/server/pages";
import { appliedMigrations, runDown, runPending, runRevert, type LoadedMigration } from "../../src/server/content-migrations";
import { contentHealth } from "../../src/server/content-health";
import { isEncrypted, openData } from "../../src/server/encryption";
import { main } from "../../src/cli";
import { defineCollection, defineComponent, LAYOUT_OUTLET, type CmsConfig } from "../../src/shared/config";
import { f } from "../../src/shared/fields";
import { content, node } from "../helpers/fixtures";

const savedKey = process.env.CMS_ENCRYPTION_KEY;
beforeAll(() => {
  process.env.CMS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
});
afterAll(() => {
  if (savedKey === undefined) delete process.env.CMS_ENCRYPTION_KEY;
  else process.env.CMS_ENCRYPTION_KEY = savedKey;
});

const leads = defineCollection({
  slug: "leads",
  name: "Leads",
  fields: { name: { type: "text" }, phone: { type: "text", encrypted: true }, note: { type: "textarea" } },
});

async function run(list: LoadedMigration[]) {
  return sql().begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(${MIGRATION_LOCK})`;
    return runPending(tx, list);
  });
}

const mig = (id: string, up: Migration["up"], extra: Partial<Migration> = {}): LoadedMigration => ({
  id,
  migration: defineMigration({ up, ...extra }),
});

async function pageRow(id: string) {
  const [r] = await sql()`select draft, published from cms_pages where id = ${id}`;
  return r;
}

describe("content migrations", () => {
  beforeEach(async () => {
    await cols.syncCodeCollections([leads]);
  });

  it("rewrites drafts and published trees of pages, templates and the layout", async () => {
    const page = await pages.createPage({
      path: "/",
      title: "Home",
      draft: content([node("cta", { title: "A" }), node("section", {}, { content: [node("cta", { title: "B" })] })]),
    });
    await pages.publishPage(page.id);
    await pages.updatePage(page.id, { draft: content([node("cta", { title: "Draft only" })]) });
    const layout = await pages.createLayoutPage();
    await pages.updatePage(layout.id, { draft: { nodes: [node("cta", { title: "Header" }), node(LAYOUT_OUTLET)], seo: {} } });
    await cols.createCollection({ slug: "posts", name: "Posts", fields: [] });
    const template = await pages.createTemplatePage("posts");
    await pages.updatePage(template.id, { draft: content([node("cta", { title: "T" })]) });

    const runs = await run([
      mig("20261202-100000-cta-to-button", (m) => {
        m.renameComponent("cta", "button");
        m.renameProp("button", "title", "label");
      }),
    ]);
    expect(runs).toEqual([{ id: "20261202-100000-cta-to-button", description: "", pages: 3, entries: 0 }]);

    const p = await pageRow(page.id);
    expect(p.draft.nodes[0]).toMatchObject({ type: "button", props: { label: "Draft only" } });
    expect(p.published.nodes[0]).toMatchObject({ type: "button", props: { label: "A" } });
    expect(p.published.nodes[1].slots.content[0]).toMatchObject({ type: "button", props: { label: "B" } });
    expect((await pageRow(layout.id)).draft.nodes.map((n: { type: string }) => n.type)).toEqual(["button", LAYOUT_OUTLET]);
    expect((await pageRow(template.id)).draft.nodes[0].type).toBe("button");
    expect(await appliedMigrations(sql())).toMatchObject([{ seq: 1, id: "20261202-100000-cta-to-button", pages: 3, entries: 0 }]);
  });

  it("runs each migration once, oldest first", async () => {
    const order: string[] = [];
    const list = [
      mig("20261202-120000-b", () => void order.push("b")),
      mig("20261202-110000-a", () => void order.push("a")),
    ];
    await run(list);
    await run(list);
    expect(order).toEqual(["a", "b"]);
  });

  it("changes nothing when any migration in the run fails", async () => {
    const page = await pages.createPage({ path: "/", title: "Home", draft: content([node("cta", { title: "A" })]) });
    await expect(
      run([
        mig("20261202-100000-ok", (m) => m.renameComponent("cta", "button")),
        mig("20261202-110000-broken", (m) =>
          m.transformProps("button", () => {
            throw new Error("boom");
          }),
        ),
      ]),
    ).rejects.toThrow(/20261202-110000-broken.*boom/);
    expect((await pageRow(page.id)).draft.nodes[0].type).toBe("cta");
    expect(await appliedMigrations(sql())).toEqual([]);
  });

  it("refuses a changed file that already ran, and bad or duplicate ids", async () => {
    await run([{ ...mig("20261202-100000-a", () => {}), hash: "one" }]);
    await expect(run([{ ...mig("20261202-100000-a", () => {}), hash: "two" }])).rejects.toThrow(/was changed after it ran/);
    await expect(run([mig("rename-cta", () => {})])).rejects.toThrow(/must look like/);
    await expect(run([mig("20261202-100000-x", () => {}), mig("20261202-100000-x", () => {})])).rejects.toThrow(/listed twice/);
  });

  it("renames, removes and transforms fields of code collection entries, re-encrypting values", async () => {
    const e = await cols.createEntry("leads", { data: { name: "Ann Lee", phone: "0612345678", note: "hi" } }, { includeCode: true });
    await run([
      mig("20261202-100000-leads", (m) => {
        m.renameField("leads", "phone", "telephone");
        m.removeField("leads", "note");
        m.transformEntries("leads", (d) => ({ ...d, firstName: String(d.name).split(" ")[0], telephone: `+31${String(d.telephone).slice(1)}` }));
      }),
    ]);
    const [row] = await sql()`select data from cms_entries where id = ${e.id}`;
    expect(Object.keys(row.data).sort()).toEqual(["firstName", "name", "telephone"]);
    expect(isEncrypted(row.data.telephone)).toBe(true);
    await cols.syncCodeCollections([{ ...leads, fields: { name: { type: "text" }, telephone: { type: "text", encrypted: true }, firstName: { type: "text" } } }]);
    const [after] = await sql()`select data from cms_entries where id = ${e.id}`;
    expect(openData("leads", after.data)).toMatchObject({ telephone: "+31612345678", firstName: "Ann", name: "Ann Lee" });
  });

  it("refuses to change a collection marketers own", async () => {
    await cols.createCollection({ slug: "posts", name: "Posts", fields: [] });
    await expect(run([mig("20261202-100000-x", (m) => m.renameField("posts", "a", "b"))])).rejects.toThrow(/marketers manage/);
  });

  it("skips a code collection that isn't in this database yet", async () => {
    await expect(run([mig("20261202-100000-x", (m) => m.renameField("not-synced", "a", "b"))])).resolves.toMatchObject([{ entries: 0 }]);
  });

  it("reverts the last migration, keeping rows edited since", async () => {
    const a = await pages.createPage({ path: "/a", title: "A", draft: content([node("cta", { title: "A" })]) });
    const b = await pages.createPage({ path: "/b", title: "B", draft: content([node("cta", { title: "B" })]) });
    await run([mig("20261202-100000-x", (m) => m.renameComponent("cta", "button"))]);
    await pages.updatePage(b.id, { draft: content([node("button", { title: "edited" })]) });
    await expect(sql().begin((tx) => runRevert(tx, "20261202-090000-other"))).rejects.toThrow(/Only the last applied/);
    const r = await sql().begin((tx) => runRevert(tx, "20261202-100000-x"));
    expect(r.restored).toBe(1);
    expect(r.skipped).toEqual([{ table: "cms_pages", id: b.id, column: "draft" }]);
    expect((await pageRow(a.id)).draft.nodes[0].type).toBe("cta");
    expect((await pageRow(b.id)).draft.nodes[0].props).toEqual({ title: "edited" });
    expect(await appliedMigrations(sql())).toEqual([]);
  });

  it("runs down() of the last migration", async () => {
    const a = await pages.createPage({ path: "/a", title: "A", draft: content([node("cta", { title: "A" })]) });
    const list = [
      mig("20261202-100000-x", (m) => m.renameComponent("cta", "button"), { down: (m) => m.renameComponent("button", "cta") }),
      mig("20261202-110000-y", () => {}),
    ];
    await run(list);
    await expect(sql().begin((tx) => runDown(tx, list, "20261202-100000-x"))).rejects.toThrow(/Only the last applied/);
    await expect(sql().begin((tx) => runDown(tx, list, "20261202-110000-y"))).rejects.toThrow(/no down/);
    await sql().begin((tx) => runRevert(tx, "20261202-110000-y"));
    await sql().begin((tx) => runDown(tx, list, "20261202-100000-x"));
    expect((await pageRow(a.id)).draft.nodes[0].type).toBe("cta");
    expect(await appliedMigrations(sql())).toEqual([]);
  });
});

describe("saving a page opened before a migration", () => {
  const rename = defineMigration({ up: (m) => m.renameComponent("cta", "button") });

  it("applies the migrations the editor missed", async () => {
    const page = await pages.createPage({ path: "/", title: "Home", draft: content([node("cta")]) });
    const opened = await pages.getPage(page.id);
    expect(opened.draft.v).toBe(0);
    await run([{ id: "20261202-100000-rename", migration: rename }]);
    const saved = await pages.updatePage(
      page.id,
      { draft: { ...opened.draft, nodes: [...opened.draft.nodes, node("cta", { title: "new" })] } },
      { migrations: { "20261202-100000-rename": rename } },
    );
    expect(saved.draft.nodes.map((n) => n.type)).toEqual(["button", "button"]);
    expect(saved.draft.v).toBe(1);
    expect((await pageRow(page.id)).draft.v).toBeUndefined();
  });

  it("asks for a reload when the migration isn't in the code or the version is unknown", async () => {
    const page = await pages.createPage({ path: "/", title: "Home", draft: content([node("cta")]) });
    const opened = await pages.getPage(page.id);
    await run([{ id: "20261202-100000-rename", migration: rename }]);
    await expect(pages.updatePage(page.id, { draft: opened.draft }, { migrations: {} })).rejects.toMatchObject({ status: 409 });
    await expect(pages.updatePage(page.id, { draft: { ...opened.draft, v: 7 } })).rejects.toMatchObject({ status: 409 });
  });

  it("takes a draft without a version as current", async () => {
    const page = await pages.createPage({ path: "/", title: "Home", draft: content([]) });
    await run([{ id: "20261202-100000-rename", migration: rename }]);
    const saved = await pages.updatePage(page.id, { draft: content([node("cta")]) });
    expect(saved.draft.nodes[0].type).toBe("cta");
  });
});

describe("content health", () => {
  const Noop = () => null;
  const config: CmsConfig = {
    components: [
      defineComponent({ name: "button", fields: { label: f.text() }, render: Noop }),
      defineComponent({ name: "section", fields: {}, slots: { body: {} }, render: Noop as never }),
    ],
    collections: [leads],
    migrations: { "20261202-100000-pending": defineMigration({ up() {} }) },
  };

  it("lists unknown components, props, slots, fields and pending migrations", async () => {
    await cols.syncCodeCollections([leads]);
    await pages.createPage({
      path: "/",
      title: "Home",
      draft: content([
        node("cta"),
        node("button", { label: "ok", title: "old" }),
        node("section", {}, { content: [node("cta")], body: [] }),
      ]),
    });
    await cols.createEntry("leads", { data: { name: "x" } }, { includeCode: true });
    await sql()`update cms_entries set data = data || '{"fax": "1"}'::jsonb`;
    const h = await contentHealth(config);
    expect(h.ok).toBe(false);
    expect(h.pendingMigrations).toEqual(["20261202-100000-pending"]);
    expect(h.unknownComponents).toMatchObject([{ component: "cta", instances: 2, pages: [{ path: "/" }] }]);
    expect(h.unknownProps).toMatchObject([{ component: "button", prop: "title", instances: 1 }]);
    expect(h.unknownSlots).toMatchObject([{ component: "section", slot: "content", instances: 1 }]);
    expect(h.unknownFields).toEqual([{ collection: "leads", field: "fax", entries: 1 }]);
  });

  it("is ok when everything matches", async () => {
    await run([{ id: "20261202-100000-pending", migration: config.migrations!["20261202-100000-pending"] }]);
    expect((await contentHealth(config)).ok).toBe(true);
  });
});

describe("ded-cms CLI", () => {
  const root = path.resolve(__dirname, "../.tmp-cli");
  const dir = path.join(root, "migrations");
  let out: string[];
  let err: string[];
  const io = (env: Record<string, string | undefined> = {}) => ({
    cwd: root,
    env: { DATABASE_URL: process.env.DATABASE_URL, ...env },
    log: (l: string) => void out.push(l),
    error: (l: string) => void err.push(l),
    now: () => new Date("2026-12-02T22:15:30Z"),
  });
  const file = (id: string, body: string) =>
    writeFileSync(
      path.join(dir, `${id}.ts`),
      `import { defineMigration } from "../../../src/migrations";\nexport default defineMigration({ ${body} });\n`,
    );

  beforeEach(() => {
    out = [];
    err = [];
    rmSync(root, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("creates a migration file and the index", async () => {
    rmSync(dir, { recursive: true, force: true });
    expect(await main(["migration:new", "cta-to-button"], io())).toBe(0);
    const { readFileSync } = await import("node:fs");
    expect(readFileSync(path.join(dir, "20261202-221530-cta-to-button.ts"), "utf8")).toContain("defineMigration");
    expect(readFileSync(path.join(dir, "index.ts"), "utf8")).toContain('"20261202-221530-cta-to-button": m20261202_221530_cta_to_button');
    expect(await main(["migration:new", "Bad Name!"], io())).toBe(1);
  });

  it("migrates in one transaction, and fails the run when a migration fails", async () => {
    const page = await pages.createPage({ path: "/", title: "Home", draft: content([node("cta")]) });
    file("20261202-100000-rename", `up(m) { m.renameComponent("cta", "button"); }`);
    file("20261202-110000-broken", `up(m) { m.transformProps("button", () => { throw new Error("nope"); }); }`);
    await main(["migration:index"], io());
    expect(await main(["migrate"], io())).toBe(1);
    expect(err.join("\n")).toMatch(/20261202-110000-broken.*nope[\s\S]*Nothing was changed/);
    expect((await pageRow(page.id)).draft.nodes[0].type).toBe("cta");

    rmSync(path.join(dir, "20261202-110000-broken.ts"));
    await main(["migration:index"], io());
    expect(await main(["migrate", "--dry-run"], io())).toBe(0);
    expect((await pageRow(page.id)).draft.nodes[0].type).toBe("cta");
    expect(await main(["migrate"], io())).toBe(0);
    expect((await pageRow(page.id)).draft.nodes[0].type).toBe("button");
    expect(await appliedMigrations(sql())).toMatchObject([{ id: "20261202-100000-rename", hash: expect.stringMatching(/^[0-9a-f]{64}$/) }]);

    file("20261202-100000-rename", `up(m) { m.renameComponent("cta", "link"); }`);
    expect(await main(["migrate"], io())).toBe(1);
    expect(err.at(-1)).toMatch(/was changed after it ran/);
  });

  it("refuses an index that doesn't match the folder", async () => {
    file("20261202-100000-a", `up() {}`);
    expect(await main(["migrate"], io())).toBe(1);
    expect(err[0]).toMatch(/migration:index/);
  });

  it("skips Vercel preview builds unless asked", async () => {
    expect(await main(["migrate"], io({ VERCEL_ENV: "preview", DATABASE_URL: "postgres://nowhere.invalid/x" }))).toBe(0);
    expect(out[0]).toMatch(/skipping migrations on a Vercel preview/);
    expect(await main(["migrate"], io({ VERCEL_ENV: "preview", CMS_MIGRATE_PREVIEW: "1" }))).toBe(0);
  });

  it("needs a database URL", async () => {
    expect(await main(["migrate"], io({ DATABASE_URL: undefined }))).toBe(1);
    expect(err[0]).toMatch(/DATABASE_URL is not set/);
  });

  it("shows status and undoes the last migration", async () => {
    await pages.createPage({ path: "/", title: "Home", draft: content([node("cta")]) });
    file("20261202-100000-rename", `up(m) { m.renameComponent("cta", "button"); }, down(m) { m.renameComponent("button", "cta"); }`);
    await main(["migration:index"], io());
    await main(["migrate"], io());
    out = [];
    expect(await main(["migrate:status"], io())).toBe(0);
    expect(out.join("\n")).toMatch(/Applied:\n {2}20261202-100000-rename[\s\S]*Pending:\n {2}\(none\)/);
    expect(await main(["migrate:down", "20261202-100000-rename"], io())).toBe(0);
    expect(await appliedMigrations(sql())).toEqual([]);
  });
});
