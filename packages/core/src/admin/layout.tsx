import type { Metadata } from "next";
import type { ReactNode } from "react";
import { toAdminMeta, type CmsConfig } from "../shared/config";
import { themeStyle } from "../shared/theme";
import { AdminProvider } from "./index";
import "./admin.css";

/**
 * Root layout for the admin panel, in its own route group so admin CSS and site CSS never mix.
 * It also holds the session, sidebar and collection list, so they stay mounted while the
 * marketer moves between admin pages (Next.js re-renders only the page below it).
 *
 * ```tsx
 * // app/(cms)/layout.tsx
 * import { AdminLayout, adminMetadata } from "@bramdenelzen/ded-cms/admin/layout";
 * import config from "../../cms.config";
 *
 * export const metadata = adminMetadata(config);
 * export default function Layout({ children }: { children: React.ReactNode }) {
 *   return <AdminLayout config={config}>{children}</AdminLayout>;
 * }
 * ```
 */
export function AdminLayout({ config, children }: { config: CmsConfig; children: ReactNode }) {
  return (
    <html
      lang="en"
      data-theme={config.admin?.theme?.mode === "dark" ? "dark" : undefined}
      style={themeStyle(config.admin?.theme)}
    >
      <body className="ded">
        <AdminProvider meta={toAdminMeta(config)}>{children}</AdminProvider>
      </body>
    </html>
  );
}

/** Title, favicon and `noindex` for the admin, from the white-label settings. */
export function adminMetadata(config: CmsConfig): Metadata {
  return {
    title: config.admin?.name ?? "ded-cms",
    robots: { index: false, follow: false },
    icons: config.admin?.favicon ? [{ url: config.admin.favicon }] : undefined,
  };
}
