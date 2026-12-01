import { answerConfirm, canvas, expect, test, uid } from "../fixtures";

/** A real 2×2 PNG, so the browser can decode it and the upload can read its size. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==",
  "base64",
);

test("upload an image, describe it, use it on a page and delete it", async ({ page, api }) => {
  const name = `photo-${uid()}.png`;
  await page.goto("/admin/media");
  await page.locator('input[type="file"]').setInputFiles({ name, mimeType: "image/png", buffer: PNG });
  const tile = page.getByRole("button", { name });
  await expect(tile).toBeVisible();

  // The file is served publicly with a sandboxing CSP.
  await tile.click();
  const src = await page.locator("aside img").getAttribute("src");
  const file = await page.request.get(src!);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-type"]).toBe("image/png");
  expect(file.headers()["content-security-policy"]).toContain("sandbox");

  // Alt text.
  await page.getByLabel("Alt text").fill("A tiny test image");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name }).click();
  await expect(page.getByLabel("Alt text")).toHaveValue("A tiny test image");

  // Pick it in an Image component on a page.
  const p = await api.post("pages", { path: `/media-${uid()}`, title: "Media page" });
  await page.goto(`/admin/pages/${p.id}`);
  await page.getByRole("button", { name: /^Image One image/ }).click();
  const props = page.getByRole("complementary", { name: "Properties" });
  await props.getByRole("button", { name: "Choose image" }).click();
  await page.getByRole("dialog").getByRole("button", { name }).click();
  await expect(canvas(page).locator(`img[src="${src}"]`)).toBeVisible();
  await expect(canvas(page).locator(`img[src="${src}"]`)).toHaveAttribute("alt", "A tiny test image");

  // Delete it from the library.
  await page.goto("/admin/media");
  await page.getByRole("button", { name }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await answerConfirm(page, `Delete “${name}”?`, "Delete file");
  await expect(page.getByRole("button", { name })).toHaveCount(0);
  expect((await page.request.get(src!)).status()).toBe(404);
});

test("refuses files that are not allowed", async ({ page }) => {
  await page.goto("/admin/media");
  await page.locator('input[type="file"]').setInputFiles({ name: "evil.html", mimeType: "text/html", buffer: Buffer.from("<script>alert(1)</script>") });
  await expect(page.getByText("File type text/html is not allowed")).toBeVisible();
  await expect(page.getByRole("button", { name: "evil.html" })).toHaveCount(0);
});
