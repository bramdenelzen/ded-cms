/**
 * Build the package for npm: TypeScript → JavaScript + type declarations in dist/.
 *
 * - tsc keeps "use client" directives at the top of each file, so client/server boundaries survive.
 * - Files stay one-to-one (no bundling), for the same reason.
 * - Relative imports get explicit ".js" / "/index.js" extensions: this is an ES module package,
 *   and bundlers require fully specified paths there.
 * - CSS files are copied as is.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const src = path.join(root, "src");
const dist = path.join(root, "dist");

rmSync(dist, { recursive: true, force: true });
execFileSync(process.execPath, [path.join(root, "node_modules/typescript/bin/tsc"), "-p", "tsconfig.build.json"], { cwd: root, stdio: "inherit" });

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

const SPEC = /(\bfrom\s*|\bimport\s*\(?\s*|\bimport\s+)(["'])(\.{1,2}\/[^"']*)\2/g;
for (const file of walk(dist)) {
  if (!/\.(js|d\.ts)$/.test(file)) continue;
  const dir = path.dirname(file);
  const out = readFileSync(file, "utf8").replace(SPEC, (whole, pre, q, spec) => {
    if (/\.(js|css|json)$/.test(spec)) return whole;
    const abs = path.resolve(dir, spec);
    if (existsSync(abs + ".js")) return `${pre}${q}${spec}.js${q}`;
    if (existsSync(path.join(abs, "index.js"))) return `${pre}${q}${spec}/index.js${q}`;
    return whole; // e.g. an example path inside a doc comment
  });
  writeFileSync(file, out);
}

for (const file of walk(src)) {
  if (file.endsWith(".css")) cpSync(file, path.join(dist, path.relative(src, file)));
}
console.log("Built dist/");
