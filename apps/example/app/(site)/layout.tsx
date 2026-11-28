import "@/styles/site.css";
import { cms } from "@/cms";

/**
 * Root layout of the public site. Header, footer and everything else around the page
 * come from the site layout marketers build in the admin (Pages → Site layout).
 */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <cms.Layout>{children}</cms.Layout>
      </body>
    </html>
  );
}
