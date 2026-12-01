import type { Page } from "@playwright/test";
import { answerConfirm, canvas, expect, node, test, uid, type Api } from "../fixtures";

/**
 * Images are shown live from the media library: an alt text edit, a replaced file or a deleted file
 * shows on the live site on the next load (production build, real cache).
 */

/** Real PNGs (2×2 and 3×1), so the browser can decode them and the admin can read their size. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==", "base64");
const PNG_3x1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAMAAAABCAIAAACUgoPjAAAADUlEQVR4nGP4z8AAQQAR+AL+4+XvtgAAAABJRU5ErkJggg==", "base64");

const banner = (page: Page) => page.getByRole("banner");
const props = (page: Page) => page.getByRole("complementary", { name: "Properties" });

/** Upload through the media library and return the record. */
async function upload(page: Page, api: Api, name: string, alt: string) {
  await page.goto("/admin/media");
  await page.locator('input[type="file"]').first().setInputFiles({ name, mimeType: "image/png", buffer: PNG });
  await page.getByRole("button", { name }).click();
  await page.getByLabel("Alt text").fill(alt);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved")).toBeVisible();
  const all = await api.get<{ id: string; url: string; alt: string; width: number; height: number; filename: string }[]>("media");
  return all.find((m) => m.filename === name)!;
}

async function livePage(api: Api, image: Record<string, unknown>) {
  const path = `/pic-${uid()}`;
  const p = await api.post("pages", { path, title: "Picture" });
  await api.patch(`pages/${p.id}`, { draft: { seo: {}, nodes: [node("picture", { image, caption: "", rounded: false })] } });
  await api.post(`pages/${p.id}/publish`);
  return { path, page: p };
}

test("alt text, a replaced file and a deleted file show on the live page", async ({ page, api }) => {
  const name = `live-${uid()}.png`;
  const m = await upload(page, api, name, "First alt");
  const { path } = await livePage(api, { id: m.id, url: m.url, alt: m.alt, width: m.width, height: m.height });
  const img = page.locator("figure img");

  await page.goto(path);
  await expect(img).toHaveAttribute("alt", "First alt");

  // Alt text edited in the library.
  await page.goto("/admin/media");
  await page.getByRole("button", { name }).click();
  await page.getByLabel("Alt text").fill("Second alt");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved")).toBeVisible();
  await page.goto(path);
  await expect(img).toHaveAttribute("alt", "Second alt");

  // File replaced in the library: new URL, new size, alt text kept.
  await page.goto("/admin/media");
  await page.getByRole("button", { name }).click();
  await page.getByLabel("Replace file").setInputFiles({ name: "wide.png", mimeType: "image/png", buffer: PNG_3x1 });
  await expect(page.getByText("File replaced")).toBeVisible();
  await expect(page.getByText("3 × 1")).toBeVisible();
  await page.goto(path);
  const src = await img.getAttribute("src");
  expect(src).not.toBe(m.url);
  expect(src).toContain(`/${m.id}/v2-wide.png`);
  await expect(img).toHaveAttribute("width", "3");
  await expect(img).toHaveAttribute("alt", "Second alt");
  const file = await page.request.get(src!);
  expect(file.status()).toBe(200);
  expect(Buffer.from(await file.body()).equals(PNG_3x1)).toBe(true);
  // The browser really decodes the new file.
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(3);

  // Deleted from the library: the page shows no image instead of a broken one.
  await page.goto("/admin/media");
  await page.getByRole("button", { name: "wide.png" }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await answerConfirm(page, "Delete “wide.png”?", "Delete file");
  expect((await page.goto(path))?.status()).toBe(200);
  await expect(img).toHaveCount(0);
});

test("alt text typed on a placement overrides the library; clearing it follows the library again", async ({ page, api }) => {
  const name = `own-${uid()}.png`;
  const m = await upload(page, api, name, "Library alt");
  const { path, page: p } = await livePage(api, { id: m.id, url: m.url, alt: m.alt, width: m.width, height: m.height });

  await page.goto(`/admin/pages/${p.id}`);
  await canvas(page).locator("figure img").click();
  const alt = props(page).getByLabel("Alt text");
  // Empty: it uses the library's alt text.
  await expect(alt).toHaveValue("");
  await alt.fill("Alt for this page");
  await expect(canvas(page).locator("figure img")).toHaveAttribute("alt", "Alt for this page");
  await expect(banner(page).getByText("Draft saved")).toBeVisible();
  await banner(page).getByRole("button", { name: "Publish" }).click();
  await expect(banner(page).getByRole("button", { name: "Published" })).toBeDisabled();

  await api.patch(`media/${m.id}`, { alt: "Library alt v2" });
  await page.goto(path);
  await expect(page.locator("figure img")).toHaveAttribute("alt", "Alt for this page");

  // Clearing the override shows the library's current alt text, in the preview and once published.
  await page.goto(`/admin/pages/${p.id}`);
  await canvas(page).locator("figure img").click();
  await props(page).getByLabel("Alt text").fill("");
  await expect(canvas(page).locator("figure img")).toHaveAttribute("alt", "Library alt v2");
  await expect(banner(page).getByText("Draft saved")).toBeVisible();
  await banner(page).getByRole("button", { name: "Publish" }).click();
  await expect(banner(page).getByRole("button", { name: "Published" })).toBeDisabled();
  await page.goto(path);
  await expect(page.locator("figure img")).toHaveAttribute("alt", "Library alt v2");
});
