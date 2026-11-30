import { mkdir, rm } from "node:fs/promises";
import { chromium, expect, type FullConfig } from "@playwright/test";
import postgres from "postgres";
import { ADMIN, BASE_URL, E2E_DATABASE_URL, MEDIA_DIR } from "./env";

/**
 * Empty the e2e database, then create the first admin through the setup screen and keep the
 * session for the tests. The schema and the code collections stay, so a dev server that is
 * already running (and has migrated and synced) keeps working.
 */
export default async function globalSetup(config: FullConfig) {
  const url = new URL(E2E_DATABASE_URL);
  const name = decodeURIComponent(url.pathname.slice(1));
  if (!/_(e2e|test)$/.test(name)) {
    throw new Error(`Refusing to run e2e tests against "${name}": the name must end in "_e2e" because it gets wiped.`);
  }
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const root = postgres(admin.toString(), { max: 1, onnotice: () => {} });
  const [exists] = await root`select 1 from pg_database where datname = ${name}`;
  if (!exists) await root.unsafe(`create database "${name.replace(/"/g, '""')}"`);
  await root.end();

  const db = postgres(url.toString(), { max: 1, onnotice: () => {} });
  const [migrated] = await db`select to_regclass('public.cms_migrations') as t`;
  if (migrated.t) {
    await db`truncate cms_users, cms_sessions, cms_entries, cms_pages, cms_media cascade`;
    await db`delete from cms_collections where source = 'admin'`;
  }
  await db.end();
  await rm(MEDIA_DIR, { recursive: true, force: true });
  await mkdir(MEDIA_DIR, { recursive: true });

  const { launchOptions } = config.projects[0].use;
  const browser = await chromium.launch(launchOptions);
  const page = await browser.newPage({ baseURL: BASE_URL });
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Create the first admin" })).toBeVisible();
  await page.getByLabel("Name").fill(ADMIN.name);
  await page.getByLabel("Email").fill(ADMIN.email);
  await page.getByLabel("Password").fill(ADMIN.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Pages", level: 1 })).toBeVisible();
  await page.context().storageState({ path: "./.auth/admin.json" });
  // A server reused from an earlier run may still cache data from the wiped database.
  const cleared = await page.request.post("/api/cms/cache/clear", { headers: { "x-ded-cms": "1" } });
  expect(cleared.ok()).toBe(true);
  await browser.close();
}
