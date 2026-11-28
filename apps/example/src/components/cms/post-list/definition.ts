import { defineComponent, f, type Entry } from "@bramdenelzen/ded-cms";
import { PostList, type PostCard } from "./component";

const samplePosts: Entry<Record<string, unknown>, PostCard>[] = [1, 2, 3].map((i) => ({
  id: `sample-${i}`,
  collection: "blog",
  slug: `post-${i}`,
  url: "#",
  publishedAt: null,
  data: {},
  fields: { title: `Sample post ${i}`, description: "A short summary of what this post is about.", image: null, date: `2026-11-0${i}` },
}));

export const postList = defineComponent({
  name: "post-list",
  label: "Post list",
  category: "Blog",
  description: "Shows entries from a collection, like the latest blog posts.",
  fields: {
    posts: f.collectionQuery({
      label: "Which posts",
      defaultLimit: 3,
      // Marketers choose which collection field fills each part of a card.
      map: {
        title: { kind: "text", label: "Title", default: ["title", "name"] },
        description: { kind: "text", label: "Description", default: ["excerpt", "description", "summary"] },
        image: { kind: "image", label: "Image", default: ["cover", "image"] },
        date: { kind: "date", label: "Date", default: "date" },
      },
    }),
    layout: f.select({
      options: [
        { label: "Grid", value: "grid" },
        { label: "List", value: "list" },
      ],
      default: "grid",
    }),
    emptyText: f.text({ label: "Text when there are no posts", default: "No posts yet." }),
  },
  examples: [{ name: "Grid", props: { posts: samplePosts } }],
  render: PostList,
});
