#!/usr/bin/env node
// The published package runs the compiled CLI from dist/. Inside the ded-cms monorepo the source is
// there (and dist/ may be stale or missing), so jiti loads the TypeScript directly.
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const src = fileURLToPath(new URL("../src/cli/index.ts", import.meta.url));
const dist = fileURLToPath(new URL("../dist/cli/index.js", import.meta.url));
let cli;
if (existsSync(src)) {
  const { createJiti } = await import("jiti");
  cli = await createJiti(import.meta.url).import(src);
} else {
  cli = await import(pathToFileURL(dist).href);
}
const code = await cli.main(process.argv.slice(2), {
  cwd: process.cwd(),
  env: process.env,
  log: (l) => console.log(l),
  error: (l) => console.error(l),
});
process.exit(code);
