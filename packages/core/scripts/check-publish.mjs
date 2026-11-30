/**
 * Runs before `publish` (prepublishOnly). Stops `npm publish`, which ignores `publishConfig.exports`
 * and would upload a package whose exports point at src/ files that are not in it (0.4.0 and 0.4.1).
 * `pnpm publish` swaps in the exports that point at dist/.
 */
import { pathToFileURL } from "node:url";

/** True when the package manager running this script is pnpm, from npm_config_user_agent ("pnpm/10.28.0 npm/? node/..."). */
export function isPnpm(userAgent) {
  return typeof userAgent === "string" && userAgent.startsWith("pnpm/");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href && !isPnpm(process.env.npm_config_user_agent)) {
  console.error(
    [
      "",
      "Publish this package with pnpm, not npm:",
      "",
      "  pnpm publish --access public",
      "",
      "npm ignores publishConfig.exports, so the published exports would point at src/ files that are not in the package.",
      "",
    ].join("\n"),
  );
  process.exit(1);
}
