import { defineComponent, f, type Entry } from "@ded-cms/core";
import { PostList, type Post } from "./component";

const samplePosts: Entry<Post>[] = [1, 2, 3].map((i) => ({
  id: `sample-${i}`,
  collection: "blog",
  slug: `post-${i}`,
  url: "#",
  publishedAt: null,
  data: { title: `Sample post ${i}`, excerpt: "A short summary of what this post is about.", date: `2026-11-0${i}` },
}));

export const postList = defineComponent({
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
  render: PostList,
});
