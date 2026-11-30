import { ADMIN } from "../env";
import { expect, test, uid } from "../fixtures";

test.describe("logged out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("shows the login screen once an admin exists, with the white-label name", async ({ page }) => {
    await page.goto("/admin/pages");
    await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
    await expect(page.getByText("Example CMS")).toBeVisible();
    await expect(page.getByText("Edit the Example website.")).toBeVisible();
  });

  test("refuses a wrong password", async ({ page }) => {
    await page.goto("/admin");
    await page.getByLabel("Email").fill(ADMIN.email);
    await page.getByLabel("Password").fill("wrong-password");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByText("Wrong email or password")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  });

  test("logs in, keeps the session across reloads, and logs out", async ({ page }) => {
    await page.goto("/admin");
    await page.getByLabel("Email").fill(ADMIN.email.toUpperCase());
    await page.getByLabel("Password").fill(ADMIN.password);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByRole("heading", { name: "Pages", level: 1 })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Pages", level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
    await page.goto("/admin/pages");
    await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
  });

  test("the API refuses anonymous requests", async ({ request }) => {
    expect((await request.get("/api/cms/pages")).status()).toBe(401);
    expect((await request.post("/api/cms/pages", { data: { path: "/x", title: "X" } })).status()).toBe(403);
  });
});

test("admins add users, and roles limit what they see", async ({ page, browser }) => {
  const email = `editor-${uid()}@example.com`;
  await page.goto("/admin/users");
  await page.getByRole("button", { name: "Add user" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill(email);
  await dialog.getByLabel("Password").fill("editor-password");
  await dialog.getByLabel("Role").selectOption("viewer");
  await dialog.getByRole("button", { name: /Add|Create/ }).click();
  await expect(page.getByRole("row", { name: new RegExp(email) })).toBeVisible();

  // Log in as the new viewer in a separate browser context.
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const viewer = await ctx.newPage();
  await viewer.goto("/admin");
  await viewer.getByLabel("Email").fill(email);
  await viewer.getByLabel("Password").fill("editor-password");
  await viewer.getByRole("button", { name: "Log in" }).click();
  await expect(viewer.getByRole("heading", { name: "Pages", level: 1 })).toBeVisible();
  await expect(viewer.getByRole("link", { name: "Users" })).toHaveCount(0);
  expect((await viewer.request.post("/api/cms/pages", { data: { path: "/v", title: "V" }, headers: { "x-ded-cms": "1" } })).status()).toBe(403);

  // Promote to editor: they can now create pages, but still not manage users.
  await page.getByRole("combobox", { name: `Role of ${email}` }).selectOption("editor");
  await expect(page.getByRole("combobox", { name: `Role of ${email}` })).toHaveValue("editor");
  await expect.poll(async () => (await viewer.request.get("/api/cms/auth/me").then((r) => r.json())).user.role).toBe("editor");
  expect((await viewer.request.get("/api/cms/users")).status()).toBe(403);
  await ctx.close();
});
