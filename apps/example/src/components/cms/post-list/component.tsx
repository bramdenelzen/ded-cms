import type { Entry, ImageValue } from "@ded-cms/core";
import { formatDate } from "@/lib/format";
import styles from "./styles.module.css";

/** Marketers own the blog schema, so every field may be missing. */
export type Post = { title?: string; excerpt?: string; date?: string; cover?: ImageValue | null };

export interface PostListProps {
  posts: Entry[];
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
          {(posts as Entry<Post>[]).map((post) => {
            const content = (
              <>
                <div className={styles.thumb} style={post.data.cover?.url ? { backgroundImage: `url("${post.data.cover.url}")` } : undefined} />
                {post.data.date && <span className={styles.date}>{formatDate(post.data.date)}</span>}
                <h3 className={styles.title}>{post.data.title ?? "Untitled"}</h3>
                {post.data.excerpt && <p className={styles.excerpt}>{post.data.excerpt}</p>}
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
