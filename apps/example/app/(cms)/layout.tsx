import "@ded-cms/core/admin.css";
import { themeStyle } from "@ded-cms/core";
import config from "../../cms.config";

export const metadata = {
  title: config.admin?.name ?? "ded-cms",
  robots: { index: false, follow: false },
  icons: config.admin?.favicon ? [{ url: config.admin.favicon }] : undefined,
};

/** Root layout of the admin panel. It is separate from the site layout, so styles never mix. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" style={themeStyle(config.admin?.theme)}>
      <body className="ded">{children}</body>
    </html>
  );
}
