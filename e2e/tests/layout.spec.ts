import { canvas, expect, node, test, uid } from "../fixtures";

test.afterEach(async ({ api }) => {
  // The layout wraps every page, so take it offline for the tests that follow.
  const layout = (await api.get<any[]>("pages")).find((p) => p.isLayout);
  if (layout?.published) await api.post(`pages/${layout.id}/unpublish`);
});

test("the site layout puts a marketer-built header around every page", async ({ page, api }) => {
  const path = `/with-layout-${uid()}`;
  const p = await api.post("pages", { path, title: "Inside" });
  await api.patch(`pages/${p.id}`, { draft: { seo: {}, nodes: [node("text", { body: "Page body text" })] } });
  await api.post(`pages/${p.id}/publish`);

  await page.goto("/admin/pages");
  await page.getByRole("button", { name: "Set up the site layout" }).click();
  await expect(page.getByRole("banner").getByText("Site layout")).toBeVisible();

  // Header goes above the page content area.
  await page.getByRole("tab", { name: "Layers" }).click();
  await expect(page.getByRole("tree").getByRole("treeitem")).toHaveCount(1);
  await page.getByRole("tab", { name: "Add" }).click();
  await page.getByRole("button", { name: /^Site header/ }).click();
  const props = page.getByRole("complementary", { name: "Properties" });
  await props.getByLabel("Site name").fill("Corner Café");
  await expect(canvas(page).getByText("Corner Café")).toBeVisible();

  // Build the menu: a new item, nested into the dropdown of the item above it.
  await props.getByRole("button", { name: "Add menu item" }).click();
  const added = props.getByRole("listitem").filter({ hasText: "Untitled item" });
  // URL first: once the label is typed the item is no longer "Untitled item".
  await added.getByRole("textbox", { name: "URL" }).fill("/hours");
  await added.getByRole("textbox", { name: "Label" }).fill("Opening hours");
  await props.getByRole("listitem").filter({ hasText: "Opening hours" }).last().getByRole("button", { name: "Put in the dropdown of the item above" }).click();
  // And one with an unsafe URL, which the site must neutralize.
  await props.getByRole("button", { name: "Add menu item" }).click();
  const evil = props.getByRole("listitem").filter({ hasText: "Untitled item" });
  await evil.getByRole("textbox", { name: "URL" }).fill("javascript:alert(document.cookie)");
  await evil.getByRole("textbox", { name: "Label" }).fill("Sneaky");

  await page.getByRole("tab", { name: "Layers" }).click();
  const items = page.getByRole("tree").getByRole("treeitem");
  await expect(items).toHaveCount(2);
  // Put the header first.
  const header = items.filter({ hasText: "Site header" });
  if ((await items.first().textContent())?.includes("Site header") !== true) await header.getByRole("button", { name: "Move up" }).click();
  await expect(items.first()).toContainText("Site header");

  await page.getByRole("button", { name: /^Publish/ }).click();
  await expect(page.getByRole("button", { name: "Published" })).toBeDisabled();

  const site = await page.context().newPage();
  await site.goto(path);
  await expect(site.getByText("Corner Café")).toBeVisible();
  await expect(site.getByText("Page body text")).toBeVisible();
  await expect(site.getByRole("link", { name: "Opening hours", includeHidden: true })).toHaveAttribute("href", "/hours");
  await expect(site.getByRole("link", { name: "Sneaky", includeHidden: true })).toHaveAttribute("href", "#");
  expect(await site.content()).not.toContain("javascript:");
  // Header comes before the page content in the document.
  const html = await site.content();
  expect(html.indexOf("Corner Café")).toBeLessThan(html.indexOf("Page body text"));
});

test("the layout needs exactly one page content area", async ({ api }) => {
  const layout = await api.post("pages/layout");
  const outlet = layout.draft.nodes.find((n: { type: string }) => n.type === "$content");
  await expect(api.patch(`pages/${layout.id}`, { draft: { seo: {}, nodes: [node("site-header")] } })).rejects.toThrow(/exactly one page content area/);
  await expect(api.patch(`pages/${layout.id}`, { draft: { seo: {}, nodes: [outlet, { ...outlet, id: "second" }] } })).rejects.toThrow(/exactly one/);
});
