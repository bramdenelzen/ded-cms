import type { Entry, ImageValue } from "@bramdenelzen/ded-cms";
import { formatDate } from "@/lib/format";
import styles from "./styles.module.css";

/** What each card shows. Marketers pick which collection field fills each one (see definition.ts). */
export type PostCard = { title: string; description: string; image: ImageValue | null; date: string };

export interface PostListProps {
  posts: Entry<Record<string, unknown>, PostCard>[];
  layout: "grid" | "list";
  emptyText: string;
}

export function PostList({ posts, layout, emptyText }: PostListProps) {
  return (
    <div className="container">
      {posts.length === 0 ? (
        <p className={styles.empty}>{emptyText}</p>
      ) : (
        <div className={`${styles.posts} ${layout === "list" ? styles.list : ""}`}>
          {posts.map((post) => {
            const { title, description, image, date } = post.fields;
            const content = (
              <>
                {image?.url && <div className={styles.thumb} style={{ backgroundImage: `url("${image.url}")` }} role="img" aria-label={image.alt} />}
                {date && <span className={styles.date}>{formatDate(date)}</span>}
                <h3 className={styles.title}>{title || "Untitled"}</h3>
                {description && <p className={styles.excerpt}>{description}</p>}
              </>
            );
            // url is null until the collection has its own pages (base path + published template).
            return post.url ? (
              <a key={post.id} className={styles.card} href={post.url}>
                {content}
              </a>
            ) : (
              <div key={post.id} className={styles.card}>
                {content}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
