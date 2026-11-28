import type { ImageValue } from "@bramdenelzen/ded-cms";
import { formatDate } from "@/lib/format";
import styles from "./styles.module.css";

export interface PostHeaderProps {
  title: string;
  date: string;
  intro: string;
  cover: ImageValue | null;
}

export function PostHeader({ title, date, intro, cover }: PostHeaderProps) {
  return (
    <header className={`container ${styles.header}`}>
      {date && <div className={styles.meta}>{formatDate(date)}</div>}
      <h1>{title}</h1>
      {intro && <p className={styles.intro}>{intro}</p>}
      {cover && (
        <img className={styles.cover} src={cover.url} alt={cover.alt} width={cover.width ?? undefined} height={cover.height ?? undefined} />
      )}
    </header>
  );
}
