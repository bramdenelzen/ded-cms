import type { Page } from "@playwright/test";
import { answerConfirm, canvas, expect, test, uid } from "../fixtures";

/** Create a page through the "New page" dialog and land in the editor. */
async function newPage(page: Page, title: string, path: string) {
  await page.goto("/admin/pages");
  await page.getByRole("button", { name: "New page" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New page" });
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByLabel("URL path").fill(path);
  await dialog.getByRole("button", { name: "Create page" }).click();
  await expect(page.getByRole("banner").getByText(path, { exact: true })).toBeVisible();
}

const props = (page: Page) => page.getByRole("complementary", { name: "Properties" });
const banner = (page: Page) => page.getByRole("banner");
const saved = (page: Page) => expect(banner(page).getByText("Draft saved")).toBeVisible();

test("a marketer builds a page, publishes it and it goes live", async ({ page }) => {
  const path = `/landing-${uid()}`;
  await newPage(page, "Landing", path);
  await expect(banner(page).getByText("Draft", { exact: true })).toBeVisible();

  // Add a hero from the component gallery and edit it; the canvas updates as you type.
  await page.getByRole("button", { name: /^Hero/ }).click();
  await expect(props(page).getByRole("heading", { name: "Hero" })).toBeVisible();
  await props(page).getByLabel("Title").fill("Fresh coffee, every morning");
  await expect(canvas(page).getByText("Fresh coffee, every morning")).toBeVisible();
  await saved(page);

  // Not live before publishing.
  expect((await page.request.get(path)).status()).toBe(404);

  await banner(page).getByRole("button", { name: "Publish" }).click();
  await expect(banner(page).getByRole("button", { name: "Published" })).toBeDisabled();
  await expect(banner(page).getByRole("link", { name: "View live" })).toHaveAttribute("href", path);

  const site = await page.context().newPage();
  await site.goto(path);
  await expect(site.getByRole("heading", { name: "Fresh coffee, every morning" })).toBeVisible();
  await expect(site).toHaveTitle("Landing");

  // A later draft edit stays off the live site until the next publish.
  await props(page).getByLabel("Title").fill("Fresh tea, every afternoon");
  await saved(page);
  await expect(banner(page).getByRole("button", { name: "Publish" })).toBeEnabled();
  await site.reload();
  await expect(site.getByRole("heading", { name: "Fresh coffee, every morning" })).toBeVisible();

  await banner(page).getByRole("button", { name: "Publish" }).click();
  await expect(banner(page).getByRole("button", { name: "Published" })).toBeDisabled();
  await site.reload();
  await expect(site.getByRole("heading", { name: "Fresh tea, every afternoon" })).toBeVisible();

  // The page list shows it as published.
  await page.goto("/admin/pages");
  await expect(page.getByRole("row", { name: new RegExp(`Landing ${path} Published`) })).toBeVisible();
});

test("components can be reordered, duplicated, deleted, undone and redone", async ({ page }) => {
  await newPage(page, "Layers", `/layers-${uid()}`);
  await page.getByRole("button", { name: /^Hero/ }).click();
  await page.getByRole("button", { name: /^Text Paragraphs/ }).click();
  await page.getByRole("tab", { name: "Layers" }).click();
  const tree = page.getByRole("tree");
  await expect(tree.getByRole("treeitem")).toHaveText([/^Hero/, /^Text/]);

  // Move the text up, above the hero.
  await tree.getByRole("treeitem", { name: /^Text/ }).getByRole("button", { name: "Move up" }).click();
  await expect(tree.getByRole("treeitem")).toHaveText([/^Text/, /^Hero/]);
  await expect(canvas(page).locator("[data-ded-node]")).toHaveCount(2);

  // Duplicate, then delete from the properties panel.
  await props(page).getByRole("button", { name: "Duplicate" }).click();
  await expect(tree.getByRole("treeitem")).toHaveCount(3);
  await expect(canvas(page).locator("[data-ded-node]")).toHaveCount(3);
  await props(page).getByRole("button", { name: "Delete" }).click();
  await expect(tree.getByRole("treeitem")).toHaveCount(2);

  // Undo brings the copy back, redo removes it again.
  await banner(page).getByRole("button", { name: "Undo" }).click();
  await expect(tree.getByRole("treeitem")).toHaveCount(3);
  await banner(page).getByRole("button", { name: "Redo" }).click();
  await expect(tree.getByRole("treeitem")).toHaveCount(2);
  await saved(page);

  // The order survives a reload (it was autosaved).
  await page.reload();
  await page.getByRole("tab", { name: "Layers" }).click();
  await expect(page.getByRole("tree").getByRole("treeitem")).toHaveText([/^Text/, /^Hero/]);
});

test("clicking a component on the canvas selects it", async ({ page }) => {
  await newPage(page, "Select", `/select-${uid()}`);
  await page.getByRole("button", { name: /^Hero/ }).click();
  await page.getByRole("button", { name: /^Call to action/ }).click();
  await expect(props(page).getByRole("heading", { name: "Call to action" })).toBeVisible();
  await canvas(page).getByText("Build pages without waiting on developers").click();
  await expect(props(page).getByRole("heading", { name: "Hero" })).toBeVisible();
});

test("the preview width switches between devices", async ({ page }) => {
  await newPage(page, "Widths", `/widths-${uid()}`);
  const frame = page.locator('iframe[title="Page preview"]');
  const width = async () => (await frame.boundingBox())!.width;
  const desktop = await width();
  await page.getByRole("group", { name: "Preview width" }).getByRole("button", { name: "mobile" }).click();
  await expect(page.getByRole("button", { name: "mobile" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(width).toBeLessThan(500);
  expect(desktop).toBeGreaterThan(500);
});

test("reserved and duplicate paths are refused", async ({ page }) => {
  const path = `/taken-${uid()}`;
  await newPage(page, "Taken", path);
  await page.goto("/admin/pages");
  await page.getByRole("button", { name: "New page" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New page" });
  await dialog.getByLabel("Title").fill("Nope");
  await dialog.getByLabel("URL path").fill("/admin/settings");
  await dialog.getByRole("button", { name: "Create page" }).click();
  await expect(dialog.getByText("This path is reserved")).toBeVisible();
  await dialog.getByLabel("URL path").fill(path);
  await dialog.getByRole("button", { name: "Create page" }).click();
  await expect(dialog.getByText(`A page already exists at ${path}`)).toBeVisible();
});

test("SEO settings reach the live page", async ({ page }) => {
  const path = `/seo-${uid()}`;
  await newPage(page, "SEO page", path);
  await props(page).getByLabel("Search title").fill("Best coffee in town");
  await props(page).getByLabel("Search description").fill("We roast every day.");
  await saved(page);
  await banner(page).getByRole("button", { name: "Publish" }).click();
  await expect(banner(page).getByRole("button", { name: "Published" })).toBeDisabled();

  const site = await page.context().newPage();
  await site.goto(path);
  await expect(site).toHaveTitle("Best coffee in town");
  await expect(site.locator('meta[name="description"]')).toHaveAttribute("content", "We roast every day.");
  await expect(site.locator('meta[name="robots"]')).toHaveCount(0);
  expect(await (await site.request.get("/sitemap.xml")).text()).toContain(path);

  await props(page).getByRole("switch", { name: "Hide from search engines" }).click();
  await saved(page);
  await banner(page).getByRole("button", { name: "Publish" }).click();
  await expect(banner(page).getByRole("button", { name: "Published" })).toBeDisabled();
  await site.reload();
  await expect(site.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  expect(await (await site.request.get("/sitemap.xml")).text()).not.toContain(path);
});

test("discard changes, unpublish and delete a page", async ({ page }) => {
  const path = `/lifecycle-${uid()}`;
  await newPage(page, "Lifecycle", path);
  await page.getByRole("button", { name: /^Hero/ }).click();
  await props(page).getByLabel("Title").fill("Version one");
  await saved(page);
  await banner(page).getByRole("button", { name: "Publish" }).click();
  await expect(banner(page).getByRole("button", { name: "Published" })).toBeDisabled();

  await props(page).getByLabel("Title").fill("Version two");
  await saved(page);
  // After a reload nothing is selected, so the page settings show.
  await page.reload();
  await page.getByRole("button", { name: "Discard changes since last publish" }).click();
  await expect(canvas(page).getByText("Version one")).toBeVisible();

  await page.getByRole("button", { name: "Unpublish" }).click();
  await expect(banner(page).getByText("Draft", { exact: true })).toBeVisible();
  expect((await page.request.get(path)).status()).toBe(404);

  // Deleting asks first, in the admin's own dialog. Cancel (the focused button) and Escape keep the page.
  await page.getByRole("button", { name: "Delete page" }).click();
  const ask = page.getByRole("alertdialog", { name: "Delete “Lifecycle”?" });
  await expect(ask).toContainText("This cannot be undone.");
  await expect(ask.getByRole("button", { name: "Cancel" })).toBeFocused();
  // Focus stays inside the dialog.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(ask.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(ask).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete page" })).toBeFocused();
  await page.getByRole("button", { name: "Delete page" }).click();
  await answerConfirm(page, "Delete “Lifecycle”?", "Cancel");
  await expect(page).not.toHaveURL(/\/admin\/pages$/);

  await page.getByRole("button", { name: "Delete page" }).click();
  await answerConfirm(page, "Delete “Lifecycle”?", "Delete page");
  await expect(page).toHaveURL(/\/admin\/pages$/);
  await expect(page.getByRole("link", { name: "Lifecycle" })).toHaveCount(0);
});

test("the desktop preview renders at a real desktop width, scaled to fit the canvas", async ({ page }) => {
  await newPage(page, "Wide", `/wide-${uid()}`);
  await page.getByRole("button", { name: /^Hero/ }).click();
  await props(page).getByLabel("Title").fill("Seen at desktop width");
  const frame = canvas(page);
  await expect(frame.getByText("Seen at desktop width")).toBeVisible();

  // Desktop is the default: the site lays out at 1440px even though the canvas is narrower,
  // and the iframe is scaled down so all of it fits on screen.
  const iframe = page.locator('iframe[title="Page preview"]');
  await expect.poll(() => frame.locator("html").evaluate(() => window.innerWidth)).toBe(1440);
  const canvasBox = (await page.locator(".canvas").boundingBox())!;
  const frameBox = (await iframe.boundingBox())!;
  expect(frameBox.width).toBeLessThan(1440);
  expect(frameBox.width).toBeLessThanOrEqual(canvasBox.width);
  const zoom = Math.round((frameBox.width / 1440) * 100);
  await expect(banner(page).getByText(`${zoom}%`, { exact: true })).toBeVisible();

  // Clicking through the scale still selects the component under the pointer.
  await page.getByRole("button", { name: /^Text Paragraphs/ }).click();
  await expect(props(page).getByRole("heading", { name: "Text" })).toBeVisible();
  await frame.getByText("Seen at desktop width").click();
  await expect(props(page).getByRole("heading", { name: "Hero" })).toBeVisible();

  // Tablet fits without scaling: real 768px, no zoom label.
  await banner(page).getByRole("button", { name: "tablet" }).click();
  await expect.poll(() => frame.locator("html").evaluate(() => window.innerWidth)).toBe(768);
  await expect(banner(page).getByText(/^\d+%$/)).toHaveCount(0);
});
