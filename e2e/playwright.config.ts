import { defineConfig, devices } from "@playwright/test";
import { BASE_URL, E2E_DATABASE_URL, MEDIA_DIR, PORT } from "./env";

/**
 * Browser end-to-end tests: the example app, built for production, against its own database.
 *
 *   docker compose up -d db
 *   pnpm e2e
 *
 * The database (E2E_DATABASE_URL, default .../ded_e2e) is wiped at the start of every run.
 */
export default defineConfig({
  testDir: "tests",
  // All tests share one database and one site (home page, site layout), so they run in order.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  globalSetup: "./global-setup.ts",
  use: {
    baseURL: BASE_URL,
    storageState: "./.auth/admin.json",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    viewport: { width: 1440, height: 900 },
    // Lets a machine with a preinstalled Chromium (another Playwright version) use it.
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    // Only `next build`, not the app's `build` script: that ends with `ded-cms migrate`, and the web
    // server starts before global setup has created the database. The core's tables are created on
    // the first request instead; the CLI has its own tests in packages/core.
    command: process.env.E2E_SKIP_BUILD
      ? "pnpm --filter example start"
      : "pnpm --filter example exec next build && pnpm --filter example start",
    cwd: "..",
    // A static page, so the readiness check doesn't run migrations before global setup wipes the database.
    url: `${BASE_URL}/cms-preview`,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    env: { PORT: String(PORT), DATABASE_URL: E2E_DATABASE_URL, MEDIA_DIR, SITE_URL: "" },
    stdout: "ignore",
    stderr: "pipe",
  },
});
