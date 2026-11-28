import type { ImageValue, LinkValue } from "@bramdenelzen/ded-cms";
import styles from "./styles.module.css";

export interface HeroProps {
  title: string;
  subtitle: string;
  image: ImageValue | null;
  primary: LinkValue | null;
  secondary: LinkValue | null;
  align: "left" | "center";
  theme: "light" | "dark";
}

export function Hero({ title, subtitle, image, primary, secondary, align, theme }: HeroProps) {
  const withImage = !!image && align !== "center";
  return (
    <section className={[styles.hero, theme === "dark" && styles.dark, align === "center" && styles.center].filter(Boolean).join(" ")}>
      <div className={`container ${styles.inner} ${withImage ? styles.withImage : ""}`}>
        <div>
          <h1>{title}</h1>
          {subtitle && <p className={styles.lead}>{subtitle}</p>}
          {(primary?.href || secondary?.href) && (
            <div className={styles.actions}>
              {primary?.href && (
                <a className={`button ${styles.primary}`} href={primary.href} target={primary.newTab ? "_blank" : undefined}>
                  {primary.label}
                </a>
              )}
              {secondary?.href && (
                <a className="button secondary" href={secondary.href} target={secondary.newTab ? "_blank" : undefined}>
                  {secondary.label}
                </a>
              )}
            </div>
          )}
        </div>
        {image && (
          <img className={styles.image} src={image.url} alt={image.alt} width={image.width ?? undefined} height={image.height ?? undefined} />
        )}
      </div>
    </section>
  );
}
