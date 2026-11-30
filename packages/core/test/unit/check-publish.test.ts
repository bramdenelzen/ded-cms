import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script without type declarations
import { isPnpm } from "../../scripts/check-publish.mjs";

describe("check-publish", () => {
  it("accepts pnpm", () => {
    expect(isPnpm("pnpm/10.28.0 npm/? node/v22.20.0 darwin arm64")).toBe(true);
  });
  it("rejects npm, yarn and a missing user agent", () => {
    expect(isPnpm("npm/10.9.0 node/v22.20.0 darwin arm64 workspaces/false")).toBe(false);
    expect(isPnpm("yarn/1.22.22 npm/? node/v22.20.0")).toBe(false);
    expect(isPnpm(undefined)).toBe(false);
  });
});
