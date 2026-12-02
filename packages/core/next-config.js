/**
 * Wrap the app's Next.js config with what ded-cms needs.
 *
 * ```ts
 * // next.config.ts
 * import { withDedCms } from "@bramdenelzen/ded-cms/next-config";
 * export default withDedCms({ output: "standalone" });
 * ```
 *
 * Plain JavaScript on purpose: Next loads next.config before it compiles anything,
 * so this file must run in Node as is.
 *
 * @param {import("next").NextConfig} [config]
 * @returns {import("next").NextConfig}
 */
export function withDedCms(config = {}) {
  return {
    ...config,
    // The package ships TypeScript source, so Next compiles it with the app.
    transpilePackages: [...new Set([...(config.transpilePackages ?? []), "@bramdenelzen/ded-cms"])],
    // The dev badge would show up inside the editor canvas and gallery thumbnails.
    devIndicators: config.devIndicators ?? false,
    // Media on Vercel Blob is served from its own domain; allow it for next/image.
    images: {
      ...config.images,
      remotePatterns: [
        ...(config.images?.remotePatterns ?? []),
        { protocol: "https", hostname: "*.public.blob.vercel-storage.com", pathname: "/media/**" },
      ],
    },
  };
}
