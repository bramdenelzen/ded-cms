import type postgres from "postgres";
import { request as requests } from "@playwright/test";
import { ADMIN, BASE_URL } from "../env";
import { answerConfirm, expect, test, uid } from "../fixtures";

/** The example app registers one custom admin page: "Bug overview" (group Tools, role editor). */

/** Store a bug report by SQL. That skips the data cache's invalidation, so clear the cache as an admin. */
async function report(sql: postgres.Sql, data: Record<string, unknown>) {
  const [c] = await sql`select id from cms_collections where slug = 'bug-reports'`;
  await sql`
    insert into cms_entries (collection_id, data, published_data, published_at)
    values (${c.id}, ${sql.json(data as never)}, ${sql.json(data as never)}, now())`;
  const admin = await requests.newContext({ baseURL: BASE_URL, storageState: "./.auth/admin.json" });
  expect((await admin.post("/api/cms/cache/clear", { headers: { "x-ded-cms": "1" } })).ok()).toBe(true);
  await admin.dispose();
}

// Other specs read the same inbox: leave no bug reports behind.
test.afterEach(async ({ sql }) => {
  await sql`delete from cms_entries where collection_id in (select id from cms_collections where slug = 'bug-reports')`;
});

test("a custom page sits in the sidebar, renders server data in the admin's style and runs a server action", async ({ page, sql }) => {
  await sql`delete from cms_entries where collection_id in (select id from cms_collections where slug = 'bug-reports')`;
  await report(sql, { summary: "Checkout button broken", page: "/checkout", browser: "Firefox" });
  await report(sql, { summary: "Logo blurry", page: "/", browser: "Safari" });

  await page.goto("/admin");
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("group", { name: "Tools" }).getByRole("link", { name: "Bug overview" }).click();
  await expect(page).toHaveURL(/\/admin\/bug-overview$/);
  await expect(page.getByRole("heading", { name: "Bug overview", level: 1 })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Bug overview" })).toHaveAttribute("aria-current", "page");
  const table = page.getByRole("table");
  await expect(table.getByRole("row")).toHaveCount(3);
  await expect(table).toContainText("Checkout button broken");

  // Query strings reach the page; navigating keeps the admin shell mounted.
  await table.getByRole("link", { name: "/checkout" }).click();
  await expect(page.getByRole("heading", { name: "Bugs on /checkout" })).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(2);

  // A client component on the page uses the admin's confirm dialog and toast around a server action.
  await page.getByRole("link", { name: "Bug overview" }).first().click();
  await page.getByRole("button", { name: "Send test report" }).click();
  await answerConfirm(page, "Send a test bug report?", "Send report");
  await expect(page.getByText("Test report sent")).toBeVisible();
  await expect(table).toContainText("Test report from the admin");
});

test.describe("logged out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("the server sends no page data, and the page appears after logging in", async ({ page, request, sql }) => {
    const secret = `Secret ${uid()}`;
    await report(sql, { summary: secret, page: "/private" });

    const html = await (await request.get("/admin/bug-overview")).text();
    expect(html).not.toContain(secret);

    await page.goto("/admin/bug-overview");
    await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
    await page.getByLabel("Email").fill(ADMIN.email);
    await page.getByLabel("Password").fill(ADMIN.password);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByRole("heading", { name: "Bug overview", level: 1 })).toBeVisible();
    await expect(page.getByRole("table")).toContainText(secret);
  });
});

test("a viewer doesn't see the page in the sidebar and gets no data by URL", async ({ browser, api, sql }) => {
  const email = `viewer-${uid()}@example.com`;
  await api.post("users", { email, name: "Viewer", password: "viewer-password", role: "viewer" });
  const secret = `Viewer secret ${uid()}`;
  await report(sql, { summary: secret, page: "/v" });

  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const viewer = await ctx.newPage();
  await viewer.goto("/admin");
  await viewer.getByLabel("Email").fill(email);
  await viewer.getByLabel("Password").fill("viewer-password");
  await viewer.getByRole("button", { name: "Log in" }).click();
  await expect(viewer.getByRole("heading", { name: "Pages", level: 1 })).toBeVisible();
  await expect(viewer.getByRole("link", { name: "Bug overview" })).toHaveCount(0);

  await viewer.goto("/admin/bug-overview");
  await expect(viewer.getByRole("heading", { name: "You don't have access to this page" })).toBeVisible();
  expect(await (await viewer.request.get("/admin/bug-overview")).text()).not.toContain(secret);
  await ctx.close();
});
