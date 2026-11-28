import { AdminLayout, adminMetadata } from "@bramdenelzen/ded-cms/admin/layout";
import config from "../../cms.config";

export const metadata = adminMetadata(config);

/** The admin panel's own root layout, so admin CSS and site CSS never mix. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <AdminLayout config={config}>{children}</AdminLayout>;
}
