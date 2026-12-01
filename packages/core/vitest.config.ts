import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/**
 * Two projects:
 * - unit: pure logic and rendering, no database. Runs anywhere.
 * - db:   server modules against a real Postgres (TEST_DATABASE_URL, default
 *         postgres://ded:ded@localhost:5433/ded_test). The database is wiped, so its name must end in "_test".
 */
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://ded:ded@localhost:5433/ded_test";

const alias = {
  // "server-only" throws outside a React Server Components bundle; tests run in plain Node.
  "server-only": here("./test/helpers/empty.ts"),
};

export default defineConfig({
  test: {
    coverage: { provider: "v8", include: ["src/**"], reporter: ["text-summary", "text"] },
    projects: [
      {
        resolve: { alias },
        test: {
          name: "unit",
          include: ["test/unit/**/*.test.{ts,tsx}"],
          environment: "node",
        },
      },
      {
        resolve: { alias },
        test: {
          name: "db",
          include: ["test/db/**/*.test.{ts,tsx}"],
          environment: "node",
          globalSetup: ["test/helpers/global-setup.ts"],
          setupFiles: ["test/helpers/db-setup.ts"],
          env: { DATABASE_URL: TEST_DATABASE_URL },
          // All files share one database, so they run one after another.
          fileParallelism: false,
          testTimeout: 20_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
