import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script without type declarations
import { exportTargets, missingTargets } from "../../scripts/verify-pack.mjs";

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

function pkg(files: string[]) {
  const dir = mkdtempSync(path.join(tmpdir(), "verify-pack-test-"));
  dirs.push(dir);
  for (const f of files) {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    writeFileSync(path.join(dir, f), "");
  }
  return dir;
}

describe("verify-pack", () => {
  it("collects every target from nested conditional exports", () => {
    expect(exportTargets({ ".": { types: "./dist/index.d.ts", default: "./dist/index.js" }, "./a.css": "./dist/a.css" })).toEqual([
      "./dist/index.d.ts",
      "./dist/index.js",
      "./dist/a.css",
    ]);
    expect(exportTargets(undefined)).toEqual([]);
  });

  it("reports export and bin targets missing from the tarball", () => {
    const dir = pkg(["dist/index.js", "bin/cli.mjs"]);
    const manifest = {
      exports: { ".": { types: "./dist/index.d.ts", default: "./dist/index.js" } },
      bin: { cli: "./bin/cli.mjs" },
    };
    expect(missingTargets(manifest, dir)).toEqual(["./dist/index.d.ts"]);
  });

  it("passes a complete package", () => {
    const dir = pkg(["dist/index.js", "dist/index.d.ts"]);
    expect(missingTargets({ exports: { ".": { types: "./dist/index.d.ts", default: "./dist/index.js" } } }, dir)).toEqual([]);
  });
});
