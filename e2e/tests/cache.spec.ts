import { expect, node, test, uid } from "../fixtures";

/**
 * The live site caches its data reads (production build) and clears them on publish.
 * These run against `next start`, where the cache is real.
 */

async function blogWithPage(api: import("../fixtures").Api) {
  const slug = `cached-${uid()}`;
  await api.post("collections", { slug, name: `Cached ${slug}`, fields: [{ key: "title", label: "Title", type: "text", required: true }] });
  await api.patch(`collections/${slug}`, { basePath: `/${slug}` });
  const entry = await api.post(`collections/${slug}/entries`, { data: { title: "First title" }, publish: true });
  const template = await api.post(`collections/${slug}/template`);
  await api.patch(`pages/${template.id}`, { draft: { seo: {}, nodes: [node("post-header", { title: { $bind: "title" } })] } });
  await api.post(`pages/${template.id}/publish`);
  // The list sits inside a section: a nested component.
  const path = `/${slug}-list`;
  const p = await api.post("pages", { path, title: "List" });
  await api.patch(`pages/${p.id}`, {
    draft: { seo: {}, nodes: [node("section", { heading: "Latest" }, { content: [node("post-list", { posts: { collection: slug, limit: 10 } })] })] },
  });
  await api.post(`pages/${p.id}/publish`);
  return { slug, entry, template, page: p, path };
}

test("publishing an entry updates the cached list it is nested in and its own page", async ({ page, api }) => {
  const { slug, entry, path } = await blogWithPage(api);
  await page.goto(path);
  await expect(page.getByText("First title")).toBeVisible();
  await page.goto(`/${slug}/${entry.slug}`);
  await expect(page.getByRole("heading", { name: "First title" })).toBeVisible();

  // A draft save leaves the live site as it is.
  await api.patch(`entries/${entry.id}`, { data: { title: "Second title" } });
  await page.goto(path);
  await expect(page.getByText("First title")).toBeVisible();
  await expect(page.getByText("Second title")).toHaveCount(0);

  // Publishing shows on the very next load, nested list and entry page alike.
  await api.post(`entries/${entry.id}/publish`);
  await page.goto(path);
  await expect(page.getByText("Second title")).toBeVisible();
  await page.goto(`/${slug}/${entry.slug}`);
  await expect(page.getByRole("heading", { name: "Second title" })).toBeVisible();

  // A new entry appears in the list and gets a page; unpublishing removes both.
  const added = await api.post(`collections/${slug}/entries`, { data: { title: "Third post" }, publish: true });
  await page.goto(path);
  await expect(page.getByText("Third post")).toBeVisible();
  expect((await page.request.get(`/${slug}/${added.slug}`)).status()).toBe(200);
  await api.post(`entries/${added.id}/unpublish`);
  await page.goto(path);
  await expect(page.getByText("Third post")).toHaveCount(0);
  expect((await page.request.get(`/${slug}/${added.slug}`)).status()).toBe(404);
});

test("publishing a page or moving it shows on the next load", async ({ page, api }) => {
  const { page: p, path } = await blogWithPage(api);
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "Latest" })).toBeVisible();

  await api.patch(`pages/${p.id}`, { draft: { seo: {}, nodes: [node("section", { heading: "Newest" })] } });
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "Latest" })).toBeVisible();
  await api.post(`pages/${p.id}/publish`);
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "Newest" })).toBeVisible();

  const moved = `${path}-moved`;
  await api.patch(`pages/${p.id}`, { path: moved });
  expect((await page.request.get(path)).status()).toBe(404);
  await page.goto(moved);
  await expect(page.getByRole("heading", { name: "Newest" })).toBeVisible();
});

test("changing the template re-renders entry pages once it is published", async ({ page, api }) => {
  const { slug, entry, template } = await blogWithPage(api);
  await page.goto(`/${slug}/${entry.slug}`);
  await expect(page.getByRole("heading", { name: "First title" })).toBeVisible();
  await api.patch(`pages/${template.id}`, { draft: { seo: {}, nodes: [node("post-header", { title: "Fixed headline" })] } });
  await page.goto(`/${slug}/${entry.slug}`);
  await expect(page.getByRole("heading", { name: "First title" })).toBeVisible();
  await api.post(`pages/${template.id}/publish`);
  await page.goto(`/${slug}/${entry.slug}`);
  await expect(page.getByRole("heading", { name: "Fixed headline" })).toBeVisible();
});
