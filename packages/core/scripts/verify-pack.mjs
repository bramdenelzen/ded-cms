/**
 * Checks a packed tarball (from `pnpm pack`) before it goes to npm:
 * every path in its package.json `exports` and `bin` must exist inside the tarball.
 * This catches the 0.4.0/0.4.1 failure (exports pointing at src/ files that are not shipped)
 * and a build that silently produced no dist/ output.
 *
 *   node scripts/verify-pack.mjs path/to/bramdenelzen-ded-cms-x.y.z.tgz
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** All file paths an `exports` / `bin` value points at. */
export function exportTargets(value) {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object") return Object.values(value).flatMap(exportTargets);
  return [];
}

/** Paths from the manifest's exports and bin that are missing under `dir`. */
export function missingTargets(manifest, dir) {
  const targets = [...exportTargets(manifest.exports), ...exportTargets(manifest.bin)];
  return [...new Set(targets)].filter((t) => !existsSync(path.join(dir, t)));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const tarball = process.argv[2];
  if (!tarball) {
    console.error("Usage: node scripts/verify-pack.mjs <tarball.tgz>");
    process.exit(2);
  }
  const dir = mkdtempSync(path.join(tmpdir(), "verify-pack-"));
  try {
    execFileSync("tar", ["-xzf", tarball, "-C", dir]);
    const pkgDir = path.join(dir, "package");
    const manifest = JSON.parse(readFileSync(path.join(pkgDir, "package.json"), "utf8"));
    if (exportTargets(manifest.exports).some((t) => t.startsWith("./src/"))) {
      console.error("exports point at src/: publishConfig.exports was not applied (packed with npm instead of pnpm?).");
      process.exit(1);
    }
    const missing = missingTargets(manifest, pkgDir);
    if (missing.length) {
      console.error(`Missing from ${path.basename(tarball)}:\n${missing.map((m) => `  ${m}`).join("\n")}`);
      process.exit(1);
    }
    console.log(`${manifest.name}@${manifest.version}: all exports and bin targets are in the tarball.`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
