import { describe, expect, it } from "vitest";
import { ensureMigrated, sql } from "../../src/server/db";

describe("migrations", () => {
  it("creates every table and records each migration once", async () => {
    const tables = await sql()<{ table_name: string }[]>`
      select table_name from information_schema.tables where table_schema = 'public' order by table_name`;
    expect(tables.map((t) => t.table_name)).toEqual([
      "cms_collections",
      "cms_content_migration_rows",
      "cms_content_migrations",
      "cms_entries",
      "cms_media",
      "cms_migrations",
      "cms_pages",
      "cms_sessions",
      "cms_users",
    ]);
    const done = await sql()<{ id: number }[]>`select id from cms_migrations order by id`;
    expect(done.map((r) => r.id)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("is a no-op when run again, also from a fresh process state", async () => {
    (globalThis as { __dedMigrated?: unknown }).__dedMigrated = undefined;
    await ensureMigrated();
    await Promise.all([ensureMigrated(), ensureMigrated()]);
    const [r] = await sql()<{ n: number }[]>`select count(*)::int as n from cms_migrations`;
    expect(r.n).toBe(6);
  });

  it("allows only one site layout page", async () => {
    const draft = sql().json({ nodes: [], seo: {} });
    await sql()`insert into cms_pages (title, is_layout, draft) values ('L1', true, ${draft})`;
    await expect(sql()`insert into cms_pages (title, is_layout, draft) values ('L2', true, ${draft})`).rejects.toMatchObject({ code: "23505" });
  });

  it("requires a page to be exactly one of: path, template, layout", async () => {
    const draft = sql().json({ nodes: [], seo: {} });
    await expect(sql()`insert into cms_pages (title, draft) values ('none', ${draft})`).rejects.toMatchObject({ code: "23514" });
    await expect(sql()`insert into cms_pages (path, title, is_layout, draft) values ('/x', 'both', true, ${draft})`).rejects.toMatchObject({
      code: "23514",
    });
  });

  it("constrains roles, collection kinds, sources and admin views", async () => {
    await expect(sql()`insert into cms_users (email, password_hash, role) values ('a@b.c', 'x', 'owner')`).rejects.toMatchObject({ code: "23514" });
    await expect(sql()`insert into cms_collections (slug, name, kind) values ('a', 'A', 'other')`).rejects.toMatchObject({ code: "23514" });
    await expect(sql()`insert into cms_collections (slug, name, source) values ('a', 'A', 'plugin')`).rejects.toMatchObject({ code: "23514" });
    await expect(sql()`insert into cms_collections (slug, name, admin_view) values ('a', 'A', 'board')`).rejects.toMatchObject({ code: "23514" });
  });

  it("cascades entries and template pages when a collection row is deleted", async () => {
    const [c] = await sql()`insert into cms_collections (slug, name) values ('posts', 'Posts') returning id`;
    await sql()`insert into cms_entries (collection_id, slug) values (${c.id}, 'a')`;
    await sql()`insert into cms_pages (title, template_for, draft) values ('T', ${c.id}, ${sql().json({ nodes: [], seo: {} })})`;
    await sql()`delete from cms_collections where id = ${c.id}`;
    const [e] = await sql()<{ n: number }[]>`select count(*)::int as n from cms_entries`;
    const [p] = await sql()<{ n: number }[]>`select count(*)::int as n from cms_pages`;
    expect([e.n, p.n]).toEqual([0, 0]);
  });
});
