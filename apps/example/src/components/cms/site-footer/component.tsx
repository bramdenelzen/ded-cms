import type { MenuItem } from "@bramdenelzen/ded-cms";
import styles from "./styles.module.css";

export interface SiteFooterProps {
  columns: MenuItem[];
  smallPrint: string;
}

function FooterLink({ item }: { item: MenuItem }) {
  if (!item.href) return <span>{item.label}</span>;
  return (
    <a href={item.href} target={item.newTab ? "_blank" : undefined} rel={item.newTab ? "noreferrer" : undefined}>
      {item.label}
    </a>
  );
}

export function SiteFooter({ columns, smallPrint }: SiteFooterProps) {
  return (
    <footer className={styles.footer}>
      <div className="container">
        {columns.length > 0 && (
          <nav className={styles.columns} aria-label="Footer">
            {columns.map((col) => (
              <div key={col.id}>
                <h2 className={styles.heading}>
                  <FooterLink item={col} />
                </h2>
                {col.children.length > 0 && (
                  <ul className={styles.links}>
                    {col.children.map((l) => (
                      <li key={l.id}>
                        <FooterLink item={l} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </nav>
        )}
        <p className={styles.small}>{smallPrint || `© ${new Date().getFullYear()}`}</p>
      </div>
    </footer>
  );
}
