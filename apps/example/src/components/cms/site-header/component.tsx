import type { ImageValue, LinkValue, MenuItem } from "@bramdenelzen/ded-cms";
import { NavMenu } from "./nav-menu";
import styles from "./styles.module.css";

export interface SiteHeaderProps {
  siteName: string;
  logo: ImageValue | null;
  menu: MenuItem[];
  cta: LinkValue | null;
  sticky: boolean;
}

export function SiteHeader({ siteName, logo, menu, cta, sticky }: SiteHeaderProps) {
  return (
    <header className={`${styles.header} ${sticky ? styles.sticky : ""}`}>
      <div className={`container ${styles.inner}`}>
        <a href="/" className={styles.brand}>
          {logo?.url ? <img src={logo.url} alt={logo.alt || siteName} className={styles.logo} /> : siteName || "Home"}
        </a>
        <NavMenu items={menu} />
        {cta?.label && cta.href && (
          <a className={`button ${styles.cta}`} href={cta.href} target={cta.newTab ? "_blank" : undefined} rel={cta.newTab ? "noreferrer" : undefined}>
            {cta.label}
          </a>
        )}
      </div>
    </header>
  );
}
