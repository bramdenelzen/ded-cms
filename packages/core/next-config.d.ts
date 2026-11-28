import type { NextConfig } from "next";

/** Wrap the app's Next.js config with what ded-cms needs (transpiling the package, no dev badge in previews). */
export declare function withDedCms(config?: NextConfig): NextConfig;
