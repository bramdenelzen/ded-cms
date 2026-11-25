import path from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  // The CMS package ships TypeScript source; Next compiles it with the app.
  transpilePackages: ["@ded-cms/core"],
  output: "standalone",
  // Keep the dev badge out of the editor canvas and thumbnails.
  devIndicators: false,
  // Monorepo: trace files from the repo root so the standalone build includes the CMS package.
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
};

export default config;
