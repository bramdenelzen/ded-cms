import { expect, test, uid } from "../fixtures";

/**
 * Moving between admin pages must not rebuild the admin: the sidebar stays the same element and
 * the session is not fetched again. When the admin lived in the page instead of the layout,
 * every click dropped back to a full-screen "Loading…" and an empty sidebar (visible flicker).
 */
test("navigating the admin keeps the sidebar and session mounted", async ({ page, api }) => {
  const title = `Nav ${uid()}`;
  await api.post("pages", { path: `/nav-${uid()}`, title });
  let sessionChecks = 0;
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/cms/auth/me") sessionChecks++;
  });

  await page.goto("/admin/pages");
  const sidebar = page.getByRole("navigation", { name: "Main" });
  await expect(page.getByRole("heading", { name: "Pages", level: 1 })).toBeVisible();
  // Mark the sidebar element; a remount would replace it with an unmarked one.
  await sidebar.evaluate((el) => ((el as HTMLElement & { __e2e?: boolean }).__e2e = true));
  const marked = () => sidebar.evaluate((el) => (el as HTMLElement & { __e2e?: boolean }).__e2e === true);

  await sidebar.getByRole("link", { name: "Media" }).click();
  await expect(page.getByRole("heading", { name: "Media", level: 1 })).toBeVisible();
  expect(await marked()).toBe(true);

  await sidebar.getByRole("link", { name: "Manage collections" }).click();
  await expect(page.getByRole("heading", { name: "Collections", level: 1 })).toBeVisible();
  expect(await marked()).toBe(true);

  await sidebar.getByRole("link", { name: "Pages" }).click();
  await expect(page.getByRole("heading", { name: "Pages", level: 1 })).toBeVisible();
  expect(await marked()).toBe(true);

  // The full-screen editor and back: the sidebar returns with its links, without a new session check.
  await page.getByRole("link", { name: title }).click();
  await expect(page.getByRole("button", { name: "Back to pages" })).toBeVisible();
  await page.getByRole("button", { name: "Back to pages" }).click();
  await expect(sidebar.getByRole("link", { name: "Manage collections" })).toBeVisible();

  expect(sessionChecks).toBe(1);
});
