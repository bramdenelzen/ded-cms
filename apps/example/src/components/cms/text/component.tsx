import { RichText } from "@bramdenelzen/ded-cms/render";
import styles from "./styles.module.css";

export interface TextProps {
  /** Markdown */
  body: string;
  width: "readable" | "wide";
}

export function Text({ body, width }: TextProps) {
  return (
    <div className="container">
      <RichText value={body} className={`${styles.prose} ${width === "wide" ? styles.wide : ""}`} />
    </div>
  );
}
