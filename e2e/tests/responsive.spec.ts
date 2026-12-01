import type { Page, TestInfo } from "@playwright/test";
import path from "node:path";
import { answerConfirm, canvas, expect, test, uid } from "../fixtures";

/**
 * The admin on phones and tablets: the sidebar becomes a drawer behind a menu button, the
 * editor shows only the canvas with its panels as drawers, and no view scrolls sideways.
 *
 * Set E2E_SCREENSHOTS to a folder to keep a screenshot of every view checked here.
 */
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const TABLET = { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

async function shot(page: Page, info: TestInfo, name: string) {
  // Let fades and slides finish, so the picture shows the settled view.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
  await page.waitForTimeout(250);
  const dir = process.env.E2E_SCREENSHOTS;
  await page.screenshot({ path: dir ? path.join(dir, `${name}.png`) : info.outputPath(`${name}.png`) });
}

/** Neither the document nor the content area is wider than the screen. */
async function expectNoSideScroll(page: Page) {
  const widths = await page.evaluate(() => {
    const main = document.querySelector<HTMLElement>(".main");
    return {
      doc: document.documentElement.scrollWidth,
      main: main ? main.scrollWidth - main.clientWidth : 0,
      screen: window.innerWidth,
    };
  });
  expect(widths.doc, "page is wider than the screen").toBeLessThanOrEqual(widths.screen);
  expect(widths.main, "content area scrolls sideways").toBeLessThanOrEqual(0);
}

/** The element lies fully inside the viewport (once a drawer or sheet has finished sliding in). */
async function expectOnScreen(page: Page, locator: ReturnType<Page["locator"]>) {
  const vp = page.viewportSize()!;
  await expect
    .poll(async () => {
      const b = await locator.boundingBox();
      if (!b) return "no box";
      const inside = b.x >= 0 && b.y >= 0 && b.x + b.width <= vp.width + 0.5 && b.y + b.height <= vp.height + 0.5;
      return inside ? "on screen" : `at ${Math.round(b.x)},${Math.round(b.y)} size ${Math.round(b.width)}×${Math.round(b.height)}`;
    })
    .toBe("on screen");
}

const menu = (page: Page) => page.getByRole("button", { name: "Open menu" });
const nav = (page: Page) => page.getByRole("navigation", { name: "Main" });

test.describe("phone", () => {
  test.use(PHONE);

  test("the sidebar is a drawer behind the menu button", async ({ page }, info) => {
    await page.goto("/admin/pages");
    await expect(page.getByRole("heading", { name: "Pages", level: 1 })).toBeVisible();
    await expect(nav(page)).toBeHidden();
    await expectNoSideScroll(page);
    await shot(page, info, "phone-01-pages");

    await menu(page).click();
    await expect(menu(page)).toHaveAttribute("aria-expanded", "true");
    await expect(nav(page)).toBeVisible();
    await expectOnScreen(page, nav(page));
    await shot(page, info, "phone-02-menu-open");

    // Choosing a link navigates and closes the drawer.
    await nav(page).getByRole("link", { name: "Media" }).click();
    await expect(page.getByRole("heading", { name: "Media", level: 1 })).toBeVisible();
    await expect(nav(page)).toBeHidden();

    // Escape and the close button close it too.
    await menu(page).click();
    await expect(nav(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(nav(page)).toBeHidden();
    await menu(page).click();
    await nav(page).getByRole("button", { name: "Close menu" }).click();
    await expect(nav(page)).toBeHidden();
    await expect(menu(page)).toHaveAttribute("aria-expanded", "false");
  });

  test("lists, entry forms and collection settings fit the screen", async ({ page, api }, info) => {
    const slug = `phone${uid()}`;
    await api.post("collections", {
      slug,
      name: "Recipes",
      fields: [
        { key: "title", label: "Title", type: "text", required: true },
        { key: "summary", label: "Summary", type: "textarea" },
        { key: "servings", label: "Servings", type: "number" },
        { key: "vegetarian", label: "Vegetarian", type: "boolean" },
      ],
    });
    const entry = await api.post(`collections/${slug}/entries`, {
      data: { title: "A very long recipe title that has to wrap on a small screen", summary: "Slow-cooked", servings: 4 },
      publish: true,
    });

    await page.goto(`/admin/collections/${slug}`);
    await expect(page.getByRole("heading", { name: "Recipes", level: 1 })).toBeVisible();
    await expectNoSideScroll(page);
    await shot(page, info, "phone-03-collection");

    await page.goto(`/admin/collections/${slug}/${entry.id}`);
    await expect(page.getByLabel("Servings")).toBeVisible();
    await expectNoSideScroll(page);
    await shot(page, info, "phone-04-entry");
    // The publish box sits under the form, not beside it.
    const form = await page.getByLabel("Title").boundingBox();
    const publish = await page.getByRole("button", { name: /^Publish|^Published/ }).boundingBox();
    expect(publish!.y).toBeGreaterThan(form!.y);

    await page.goto(`/admin/collections/${slug}/schema`);
    await expect(page.getByRole("heading", { name: "Fields", exact: true })).toBeVisible();
    await expectNoSideScroll(page);
    await shot(page, info, "phone-05-schema");

    await page.goto("/admin/collections");
    await expect(page.getByRole("heading", { name: "Collections", level: 1 })).toBeVisible();
    await expectNoSideScroll(page);

    await page.goto("/admin/users");
    await expect(page.getByRole("heading", { name: "Users", level: 1 })).toBeVisible();
    await expectNoSideScroll(page);
    await shot(page, info, "phone-06-users");

    await page.goto("/admin/account");
    await expectNoSideScroll(page);
  });

  test("dialogs fit the screen", async ({ page }, info) => {
    await page.goto("/admin/pages");
    await page.getByRole("button", { name: "New page" }).first().click();
    const dialog = page.getByRole("dialog", { name: "New page" });
    await expect(dialog).toBeVisible();
    await expectOnScreen(page, dialog);
    await shot(page, info, "phone-07-dialog");
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toHaveCount(0);
  });

  test("media details open as a sheet over the grid", async ({ page }, info) => {
    const PNG = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR4nGNgYGD4z8DAwMAAAAQAAf8D3m8AAAAASUVORK5CYII=",
      "base64",
    );
    await page.goto("/admin/media");
    const name = `phone-${uid()}.png`;
    await page.locator('input[type="file"]').setInputFiles({ name, mimeType: "image/png", buffer: PNG });
    const tile = page.getByRole("button", { name });
    await expect(tile).toBeVisible();
    await expectNoSideScroll(page);
    await shot(page, info, "phone-08-media");

    await tile.click();
    const details = page.getByRole("complementary", { name: "File details" });
    await expect(details.getByLabel("Alt text")).toBeVisible();
    await expectOnScreen(page, details);
    await shot(page, info, "phone-09-media-details");
    await details.getByRole("button", { name: "Close details" }).click();
    await expect(details).toHaveCount(0);

    // Clean up, through the confirmation dialog, which must fit too.
    await tile.click();
    await details.getByRole("button", { name: "Delete" }).click();
    const confirm = page.getByRole("alertdialog", { name: /Delete/ });
    await expectOnScreen(page, confirm);
    await shot(page, info, "phone-10-confirm");
    await answerConfirm(page, /Delete/, "Delete file");
    await expect(tile).toHaveCount(0);
  });

  test("the inbox shows the list, then one message with a way back", async ({ page, sql }, info) => {
    const [c] = await sql`select id from cms_collections where slug = 'contact-messages'`;
    await sql`delete from cms_entries where collection_id = ${c.id}`;
    const msg = { name: "Phone Reader", email: "reader@example.com", message: "Is the terrace open in the evening, and can we bring a dog?" };
    await sql`insert into cms_entries (collection_id, data, published_data, published_at) values (${c.id}, ${sql.json(msg)}, ${sql.json(msg)}, now())`;

    await page.goto("/admin/inbox/contact-messages");
    // The top bar shows the unread total, since the sidebar is hidden.
    await expect(page.getByRole("banner").getByLabel("1 unread")).toBeVisible();
    const item = page.getByRole("listitem").filter({ hasText: "Phone Reader" });
    await expect(item).toBeVisible();
    await expect(page.getByText("Select a message")).toBeHidden();
    await expectNoSideScroll(page);
    await shot(page, info, "phone-11-inbox");

    await item.click();
    const detail = page.locator(".inbox-detail");
    await expect(detail.getByRole("heading", { name: "Phone Reader" })).toBeVisible();
    await expect(item).toBeHidden();
    await expectNoSideScroll(page);
    await shot(page, info, "phone-12-inbox-message");

    await detail.getByRole("button", { name: "All messages" }).click();
    await expect(item).toBeVisible();
    await sql`delete from cms_entries where collection_id = ${c.id}`;
  });

  test("the page editor shows the canvas, with its panels as drawers", async ({ page, api }, info) => {
    const path = `/phone-${uid()}`;
    const p = await api.post("pages", { path, title: "Phone page" });
    await page.goto(`/admin/pages/${p.id}`);
    const components = page.getByRole("complementary", { name: "Components" });
    const props = page.getByRole("complementary", { name: "Properties" });
    const banner = page.getByRole("banner");
    await expect(banner.getByText("Phone page")).toBeVisible();

    // Only the canvas, at full width; no preview width switch (the screen is the phone).
    await expect(components).toBeHidden();
    await expect(props).toBeHidden();
    await expect(banner.getByRole("group", { name: "Preview width" })).toBeHidden();
    const frame = await page.locator('iframe[title="Page preview"]').boundingBox();
    expect(frame!.width).toBeGreaterThanOrEqual(389);
    await expectNoSideScroll(page);
    await shot(page, info, "phone-13-editor");

    // Add a component from the drawer: it closes and the component is on the canvas.
    await banner.getByRole("button", { name: "Components and layers" }).click();
    await expect(components).toBeVisible();
    await expectOnScreen(page, components);
    await shot(page, info, "phone-14-editor-components");
    await components.getByRole("button", { name: /^Hero/ }).click();
    await expect(components).toBeHidden();
    await expect(canvas(page).getByRole("heading").first()).toBeVisible();

    // Settings for the selected component open from the top bar.
    await banner.getByRole("button", { name: "Settings" }).click();
    await expect(props.getByRole("heading", { name: "Hero" })).toBeVisible();
    await expectOnScreen(page, props);
    await props.getByLabel("Title").fill("Small screens welcome");
    await expect(canvas(page).getByText("Small screens welcome")).toBeVisible();
    await shot(page, info, "phone-15-editor-settings");
    await props.getByRole("button", { name: "Close panel" }).click();
    await expect(props).toBeHidden();

    // Tapping a component on the canvas opens its settings.
    await canvas(page).getByText("Small screens welcome").click();
    await expect(props.getByRole("heading", { name: "Hero" })).toBeVisible();
    // Escape closes the drawer first, keeping the selection.
    await page.keyboard.press("Escape");
    await expect(props).toBeHidden();

    // The layers drawer lists it.
    await banner.getByRole("button", { name: "Components and layers" }).click();
    await components.getByRole("tab", { name: "Layers" }).click();
    await expect(components.getByRole("tree").getByText("Hero")).toBeVisible();
    await page.locator(".editor-backdrop").click({ position: { x: 380, y: 400 } });
    await expect(components).toBeHidden();

    await expect(banner.getByText("Draft", { exact: true })).toBeVisible();
    await banner.getByRole("button", { name: "Publish" }).click();
    await expect(banner.getByRole("button", { name: "Published" })).toBeDisabled();
  });
});

test.describe("tablet", () => {
  test.use(TABLET);

  test("portrait uses the drawer, the editor keeps its preview width switch", async ({ page, api }, info) => {
    await page.goto("/admin/pages");
    await expect(page.getByRole("heading", { name: "Pages", level: 1 })).toBeVisible();
    await expect(nav(page)).toBeHidden();
    await expectNoSideScroll(page);
    await shot(page, info, "tablet-01-pages");
    await menu(page).click();
    await expect(nav(page)).toBeVisible();
    await shot(page, info, "tablet-02-menu-open");
    await page.keyboard.press("Escape");

    const p = await api.post("pages", { path: `/tablet-${uid()}`, title: "Tablet page" });
    await page.goto(`/admin/pages/${p.id}`);
    const banner = page.getByRole("banner");
    await expect(banner.getByRole("group", { name: "Preview width" })).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Components" })).toBeHidden();
    await expectNoSideScroll(page);
    await banner.getByRole("button", { name: "Settings" }).click();
    await expect(page.getByRole("complementary", { name: "Properties" }).getByRole("heading", { name: "Page settings" })).toBeVisible();
    await shot(page, info, "tablet-03-editor-settings");
  });

  test("landscape keeps the sidebar", async ({ page }, info) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.goto("/admin/pages");
    await expect(nav(page)).toBeVisible();
    await expect(menu(page)).toBeHidden();
    await expectNoSideScroll(page);
    await shot(page, info, "tablet-04-landscape");
  });
});
