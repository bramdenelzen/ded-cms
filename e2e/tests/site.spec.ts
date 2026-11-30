import { expect, test } from "../fixtures";

test.use({ storageState: { cookies: [], origins: [] } });

test("unknown paths show the not-found page with a 404", async ({ page }) => {
  const res = await page.goto("/this-page-does-not-exist");
  expect(res!.status()).toBe(404);
});

test("robots.txt keeps crawlers out of the CMS and points at the sitemap", async ({ request, baseURL }) => {
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Disallow: /admin");
  expect(robots).toContain("Disallow: /api/cms/");
  expect(robots).toContain("Allow: /api/cms/media/");
  expect(robots).toContain(`Sitemap: ${baseURL}/sitemap.xml`);
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  expect(sitemap.headers()["content-type"]).toContain("xml");
});

test("the gallery preview renders one component example", async ({ page }) => {
  await page.goto("/cms-preview?component=hero&example=0");
  await expect(page.getByText("Build pages without waiting on developers")).toBeVisible();
});
