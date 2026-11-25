import "@/styles/site.css";
import type { LinkValue } from "@ded-cms/core";
import { cms } from "@/cms";

export const dynamic = "force-dynamic";

/**
 * Site settings come from the "site-settings" global, which marketers edit in the admin.
 * Code must cope with it missing, because marketers own globals.
 */
type SiteSettings = { siteName?: string; navigation?: string; footerText?: string };

function parseNav(text: string | undefined): LinkValue[] {
  // One link per line: "Label | /path"
  return (text ?? "")
    .split("\n")
    .map((l) => l.split("|").map((s) => s.trim()))
    .filter(([label, href]) => label && href)
    .map(([label, href]) => ({ label, href }));
}

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const settings = (await cms.getGlobal<SiteSettings>("site-settings")) ?? {};
  const nav = parseNav(settings.navigation);
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <div className="container site-header-inner">
            <a href="/" className="logo">
              {settings.siteName || "Example site"}
            </a>
            <nav aria-label="Main">
              {nav.map((l) => (
                <a key={l.href} href={l.href}>
                  {l.label}
                </a>
              ))}
            </nav>
          </div>
        </header>
        {children}
        <footer className="site-footer">
          <div className="container">{settings.footerText || `© ${new Date().getFullYear()}`}</div>
        </footer>
      </body>
    </html>
  );
}
