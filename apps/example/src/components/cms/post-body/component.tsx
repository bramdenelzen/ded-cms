import { RichText } from "@bramdenelzen/ded-cms/render";
import styles from "./styles.module.css";

export interface PostBodyProps {
  /** Markdown */
  body: string;
}

export function PostBody({ body }: PostBodyProps) {
  return (
    <div className="container">
      <RichText value={body} className={styles.body} />
    </div>
  );
}
