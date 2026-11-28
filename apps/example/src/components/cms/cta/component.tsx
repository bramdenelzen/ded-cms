import type { LinkValue } from "@bramdenelzen/ded-cms";
import styles from "./styles.module.css";

export interface CallToActionProps {
  title: string;
  text: string;
  link: LinkValue | null;
}

export function CallToAction({ title, text, link }: CallToActionProps) {
  return (
    <div className={`container ${styles.wrap}`}>
      <div className={styles.banner}>
        <div>
          <h2 className={styles.title}>{title}</h2>
          {text && <p className={styles.text}>{text}</p>}
        </div>
        {link?.href && (
          <a className={`button ${styles.button}`} href={link.href} target={link.newTab ? "_blank" : undefined}>
            {link.label}
          </a>
        )}
      </div>
    </div>
  );
}
