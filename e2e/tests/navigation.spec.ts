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

/**
 * A view appears only once its data is in: during navigation the content area shows the previous
 * view until the next one is complete, never a header over an empty or "Loading…" body.
 */
test("switching views never shows a half-loaded view", async ({ page, api }) => {
  await api.post("pages", { path: `/swap-${uid()}`, title: `Swap ${uid()}` });
  await page.goto("/admin/media");
  const sidebar = page.getByRole("navigation", { name: "Main" });
  await expect(page.getByRole("heading", { name: "Media", level: 1 })).toBeVisible();

  // Record every frame: which view's heading is up, and whether its body is there.
  await page.evaluate(() => {
    const w = window as unknown as { __frames: { h1: string; loading: boolean; rows: number }[]; __stop: boolean };
    w.__frames = [];
    w.__stop = false;
    const tick = () => {
      w.__frames.push({
        h1: document.querySelector("main h1")?.textContent ?? "",
        loading: !!document.querySelector("main .loading"),
        rows: document.querySelectorAll("main a.row-link").length,
      });
      if (!w.__stop) requestAnimationFrame(tick);
    };
    tick();
  });
  await sidebar.getByRole("link", { name: "Pages" }).click();
  await expect(page.locator("main a.row-link").first()).toBeVisible();
  // The DOM can update between two animation frames: let the recorder see the new view before stopping it.
  await page.waitForFunction(() => (window as unknown as { __frames: { h1: string }[] }).__frames.at(-1)?.h1 === "Pages");
  const frames = await page.evaluate(() => {
    const w = window as unknown as { __frames: { h1: string; loading: boolean; rows: number }[]; __stop: boolean };
    w.__stop = true;
    return w.__frames;
  });

  expect(frames.some((f) => f.h1 === "Pages")).toBe(true);
  expect(frames.filter((f) => f.loading)).toEqual([]);
  expect(frames.filter((f) => f.h1 === "Pages" && f.rows === 0)).toEqual([]);
});
