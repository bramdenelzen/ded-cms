import { expect, node, test, uid } from "../fixtures";

/**
 * Content migrations themselves are covered by the core's db tests; here: what admins and
 * marketers see of them in the browser.
 */

test("Content health shows components the code no longer has, with links to their pages", async ({ page, api }) => {
  const title = `Orphan ${uid()}`;
  const created = await api.post("pages", { path: `/orphan-${uid()}`, title });
  await api.patch(`pages/${created.id}`, { draft: { nodes: [node("removed-widget")], seo: {} } });

  await page.goto("/admin/pages");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Content health" }).click();
  await expect(page.getByRole("heading", { name: "Content health", level: 1 })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: "removed-widget" });
  await expect(row).toContainText("Not shown on the site");
  await expect(page.getByText("No content migrations have run on this database.")).toBeVisible();

  await row.getByRole("link").click();
  await expect(page.getByRole("button", { name: "Back to pages" })).toBeVisible();
  await api.patch(`pages/${created.id}`, { draft: { nodes: [], seo: {} } });
});

test("an editor opened before a migration ran asks the marketer to reload instead of saving the old shape", async ({ page, api, sql }) => {
  const path = `/stale-${uid()}`;
  const created = await api.post("pages", { path, title: "Stale" });
  await page.goto(`/admin/pages/${created.id}`);
  await expect(page.getByRole("button", { name: "Back to pages" })).toBeVisible();

  // A deploy runs a migration while the editor is open. The example app doesn't have it in its
  // code, so the server can't bring this save up to date and refuses it.
  const id = `20261202-000000-e2e-${uid()}`;
  await sql`insert into cms_content_migrations (id) values (${id})`;
  try {
    await page.getByRole("complementary", { name: "Properties" }).getByLabel("Search title").fill("Changed");
    await expect(page.getByText("The site was updated while this page was open")).toBeVisible();
    const stored = await api.get(`pages/${created.id}`);
    expect(stored.draft.seo.title).toBeUndefined();

    await page.reload();
    await page.getByRole("complementary", { name: "Properties" }).getByLabel("Search title").fill("Changed");
    await expect(page.getByRole("banner").getByText("Draft saved")).toBeVisible();
  } finally {
    await sql`delete from cms_content_migrations where id = ${id}`;
  }
});
