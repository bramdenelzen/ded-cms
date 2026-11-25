import { defineComponent, f, type Entry, type ImageValue } from "@ded-cms/core";
import { RichText } from "@ded-cms/core/render";

/** Fields a blog collection is expected to have. Marketers own the schema, so every field is optional here. */
type Post = { title?: string; excerpt?: string; date?: string; cover?: ImageValue | null };

const fmt = (d?: string) => (d ? new Date(d).toLocaleDateString("en", { dateStyle: "long" }) : "");

const samplePosts: Entry<Post>[] = [1, 2, 3].map((i) => ({
  id: `sample-${i}`,
  collection: "blog",
  slug: `post-${i}`,
  url: "#",
  publishedAt: null,
  data: { title: `Sample post ${i}`, excerpt: "A short summary of what this post is about.", date: "2026-11-0" + i },
}));

export const PostList = defineComponent({
  name: "post-list",
  label: "Post list",
  category: "Blog",
  description: "Shows entries from a collection, like the latest blog posts.",
  fields: {
    posts: f.collectionQuery({ label: "Which posts", defaultLimit: 3 }),
    layout: f.select({
      options: [
        { label: "Grid", value: "grid" },
        { label: "List", value: "list" },
      ],
      default: "grid",
    }),
    emptyText: f.text({ label: "Text when there are no posts", default: "No posts yet." }),
  },
  examples: [{ name: "Grid", props: { posts: samplePosts as Entry[] } }],
  render: ({ posts, layout, emptyText }) => (
    <div className="container">
      {posts.length === 0 ? (
        <p className="lead">{emptyText}</p>
      ) : (
        <div className={`posts${layout === "list" ? " list" : ""}`}>
          {(posts as Entry<Post>[]).map((p) => (
            <a key={p.id} className="post-card" href={p.url ?? "#"}>
              <div className="thumb" style={p.data.cover?.url ? { backgroundImage: `url("${p.data.cover.url}")` } : undefined} />
              {p.data.date && <span className="date">{fmt(p.data.date)}</span>}
              <h3>{p.data.title}</h3>
              {p.data.excerpt && <p>{p.data.excerpt}</p>}
            </a>
          ))}
        </div>
      )}
    </div>
  ),
});

/** For collection template pages: link each field to the entry with "Use entry field". */
export const PostHeader = defineComponent({
  name: "post-header",
  label: "Article header",
  category: "Blog",
  description: "Title, date and cover image of an article.",
  fields: {
    title: f.text({ required: true }),
    date: f.date(),
    intro: f.textarea(),
    cover: f.image(),
  },
  examples: [{ name: "Article", props: { title: "How we doubled our sign-ups", date: "2026-11-20", intro: "A look behind the scenes." } }],
  render: ({ title, date, intro, cover }) => (
    <header className="container post-header prose">
      {date && <div className="meta">{fmt(date)}</div>}
      <h1>{title}</h1>
      {intro && <p className="lead">{intro}</p>}
      {cover && <img src={cover.url} alt={cover.alt} width={cover.width ?? undefined} height={cover.height ?? undefined} />}
    </header>
  ),
});

export const PostBody = defineComponent({
  name: "post-body",
  label: "Article body",
  category: "Blog",
  fields: { body: f.richText() },
  examples: [{ name: "Text", props: { body: "The article text goes here.\n\n## A subheading\n\nMore text." } }],
  render: ({ body }) => (
    <div className="container">
      <RichText value={body} className="prose" />
    </div>
  ),
});
