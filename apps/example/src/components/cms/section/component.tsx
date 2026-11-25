import type { CSSProperties, ReactNode } from "react";
import styles from "./styles.module.css";

export interface SectionProps {
  heading: string;
  background: "white" | "soft" | "dark";
  spacing: "small" | "medium" | "large";
  content: ReactNode;
}

const PADDING = { small: "32px", medium: "72px", large: "120px" };

export function Section({ heading, background, spacing, content }: SectionProps) {
  return (
    <section className={`${styles.section} ${styles[background]}`} style={{ "--pad": PADDING[spacing] ?? PADDING.medium } as CSSProperties}>
      <div className="container">
        {heading && <h2 className={styles.heading}>{heading}</h2>}
        {content}
      </div>
    </section>
  );
}
