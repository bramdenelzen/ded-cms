import path from "node:path";
import { withDedCms } from "@ded-cms/core/next-config";

export default withDedCms({
  output: "standalone",
  // Monorepo: trace files from the repo root so the standalone build includes the CMS package.
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
});
