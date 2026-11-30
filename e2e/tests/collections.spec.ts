import type { Page } from "@playwright/test";
import { canvas, expect, node, test, uid } from "../fixtures";

async function createCollection(page: Page, name: string) {
  await page.goto("/admin/collections");
  await page.getByRole("button", { name: "New collection" }).click();
  const dialog = page.getByRole("dialog", { name: "New collection" });
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByRole("button", { name: "Create" }).click();
}

test("a marketer defines a collection, adds fields and publishes entries", async ({ page }) => {
  const name = `Recipes ${uid()}`;
  await createCollection(page, name);
  // A new collection opens on its fields, and shows up in the sidebar right away.
  await expect(page.getByRole("heading", { name: "Fields and settings", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name })).toBeVisible();

  // Add a long text field.
  await page.getByRole("button", { name: "Add field" }).click();
  const fieldDialog = page.getByRole("dialog", { name: "Add field" });
  await fieldDialog.getByLabel("Label").fill("Ingredients");
  await fieldDialog.getByLabel("Type").selectOption("textarea");
  await expect(fieldDialog.getByLabel("ID")).toHaveValue("ingredients");
  await fieldDialog.getByRole("button", { name: "Add field" }).click();
  await expect(page.locator(".schema-field").filter({ hasText: "Ingredients" })).toContainText("Long text·ingredients");

  // New entry: required fields are checked on publish.
  await page.getByRole("link", { name, exact: true }).first().click();
  await page.getByRole("link", { name: "New entry" }).first().click();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText(/Required: Title/)).toBeVisible();
  await page.getByLabel("Title").fill("Pancakes");
  await page.getByLabel("Ingredients").fill("Flour, milk, eggs");
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByRole("button", { name: "Published" })).toBeVisible();

  // The list shows it, searchable.
  await page.getByRole("link", { name, exact: true }).first().click();
  await expect(page.getByRole("link", { name: "Pancakes" })).toBeVisible();
  await page.getByRole("textbox", { name: "Search entries" }).fill("nothing-matches");
  await expect(page.getByRole("link", { name: "Pancakes" })).toHaveCount(0);
  await page.getByRole("textbox", { name: "Search entries" }).fill("milk");
  await expect(page.getByRole("link", { name: "Pancakes" })).toBeVisible();
});

test("a field that holds data can't be deleted, only archived", async ({ page, api }) => {
  const slug = `menu-${uid()}`;
  await api.post("collections", {
    slug,
    name: `Menu ${slug}`,
    fields: [
      { key: "title", label: "Title", type: "text", required: true },
      { key: "price", label: "Price", type: "number" },
      { key: "notes", label: "Notes", type: "textarea" },
    ],
  });
  await api.post(`collections/${slug}/entries`, { data: { title: "Soup", price: 5 } });
  await page.goto(`/admin/collections/${slug}/schema`);

  const row = (label: string) => page.locator(".schema-field").filter({ has: page.getByText(label, { exact: true }) });
  await row("Price").getByRole("button", { name: "Delete" }).click();
  const del = page.getByRole("dialog", { name: "Delete “Price”?" });
  await expect(del.getByText("This field is still in use, so it can't be deleted.")).toBeVisible();
  await expect(del.getByText("1 entry has a value in it.", { exact: false })).toBeVisible();
  await expect(del.getByRole("button", { name: "Delete field" })).toBeDisabled();
  await del.getByRole("button", { name: "Cancel" }).click();

  // The unused field can go.
  await row("Notes").getByRole("button", { name: "Delete" }).click();
  const del2 = page.getByRole("dialog", { name: "Delete “Notes”?" });
  await expect(del2.getByText("No entry or page uses this field")).toBeVisible();
  await del2.getByRole("button", { name: "Delete field" }).click();
  await expect(row("Notes")).toHaveCount(0);

  // Archiving hides it from the entry form but keeps the data.
  await row("Price").getByRole("button", { name: "Archive" }).click();
  await expect(row("Price").getByRole("button", { name: "Restore" })).toBeVisible();
  const [entry] = (await api.get(`collections/${slug}/entries`)).entries;
  await page.goto(`/admin/collections/${slug}/${entry.id}`);
  await expect(page.getByLabel("Title")).toHaveValue("Soup");
  await expect(page.getByLabel("Price")).toHaveCount(0);
  expect((await api.get(`entries/${entry.id}`)).entry.data.price).toBe(5);
});

test("a post list shows published entries on the site and drafts on the canvas", async ({ page, api }) => {
  const slug = `news-${uid()}`;
  await api.post("collections", {
    slug,
    name: `News ${slug}`,
    fields: [
      { key: "title", label: "Title", type: "text", required: true },
      { key: "excerpt", label: "Excerpt", type: "textarea" },
    ],
  });
  await api.post(`collections/${slug}/entries`, { data: { title: "Live story", excerpt: "Out now" }, publish: true });
  await api.post(`collections/${slug}/entries`, { data: { title: "Draft story" } });
  const path = `/${slug}`;
  const p = await api.post("pages", { path, title: "News" });
  await api.patch(`pages/${p.id}`, { draft: { seo: {}, nodes: [node("post-list", { posts: { collection: slug, limit: 10 } })] } });
  await api.post(`pages/${p.id}/publish`);

  await page.goto(`/admin/pages/${p.id}`);
  await expect(canvas(page).getByText("Live story")).toBeVisible();
  await expect(canvas(page).getByText("Draft story")).toBeVisible();

  await page.goto(path);
  await expect(page.getByText("Live story")).toBeVisible();
  await expect(page.getByText("Out now")).toBeVisible();
  await expect(page.getByText("Draft story")).toHaveCount(0);
});

test("entries get their own pages through a template", async ({ page, api }) => {
  const slug = `blog-${uid()}`;
  await api.post("collections", {
    slug,
    name: `Blog ${slug}`,
    fields: [
      { key: "title", label: "Title", type: "text", required: true },
      { key: "excerpt", label: "Excerpt", type: "textarea" },
      { key: "body", label: "Body", type: "richText" },
    ],
  });
  await page.goto(`/admin/collections/${slug}/schema`);
  await page.getByLabel("Own pages").fill(`/${slug}`);
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("button", { name: "Save settings" })).toBeDisabled();

  const entry = await api.post(`collections/${slug}/entries`, {
    data: { title: "Hello <world>", excerpt: "A first post", body: "## Section\n\n<script>window.hacked = 1</script>Text" },
    publish: true,
  });
  const template = await api.post(`collections/${slug}/template`);
  await api.patch(`pages/${template.id}`, {
    draft: {
      seo: { title: "{title} | Blog" },
      nodes: [node("post-header", { title: { $bind: "title" }, intro: { $bind: "excerpt" } }), node("post-body", { body: { $bind: "body" } })],
    },
  });
  // Not live while the template is a draft.
  expect((await page.request.get(`/${slug}/hello-world`)).status()).toBe(404);
  await api.post(`pages/${template.id}/publish`);

  await page.goto(`/${slug}/${entry.slug}`);
  expect(entry.slug).toBe("hello-world");
  await expect(page.getByRole("heading", { name: "Hello <world>" })).toBeVisible();
  await expect(page.getByText("A first post")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Section" })).toBeVisible();
  await expect(page).toHaveTitle("Hello <world> | Blog");
  // Markdown is rendered without raw HTML.
  expect(await page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined();

  // The entry editor links to the live page; the sitemap lists it.
  await page.goto(`/admin/collections/${slug}/${entry.id}`);
  await expect(page.getByRole("link", { name: "View live" })).toHaveAttribute("href", `/${slug}/hello-world`);
  expect(await (await page.request.get("/sitemap.xml")).text()).toContain(`/${slug}/hello-world`);

  // Unpublishing the entry takes its page down.
  await page.getByRole("button", { name: "Unpublish" }).click();
  await expect(page.getByRole("button", { name: "Unpublish" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeVisible();
  expect((await page.request.get(`/${slug}/hello-world`)).status()).toBe(404);
});
