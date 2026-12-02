import { afterAll, beforeAll, beforeEach } from "vitest";
import { ensureMigrated, sql } from "../../src/server/db";

beforeAll(async () => {
  await ensureMigrated();
});

/** Every test starts with empty tables (the schema and migrations stay). */
beforeEach(async () => {
  await sql()`truncate cms_users, cms_sessions, cms_collections, cms_entries, cms_pages, cms_media, cms_content_migrations restart identity cascade`;
});

afterAll(async () => {
  await sql().end();
  (globalThis as { __dedSql?: unknown; __dedMigrated?: unknown }).__dedSql = undefined;
  (globalThis as { __dedSql?: unknown; __dedMigrated?: unknown }).__dedMigrated = undefined;
});
