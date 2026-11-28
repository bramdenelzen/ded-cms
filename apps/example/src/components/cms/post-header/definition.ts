import { defineComponent, f } from "@bramdenelzen/ded-cms";
import { PostHeader } from "./component";

/** Meant for collection template pages: marketers link each field to the entry with "Use entry field". */
export const postHeader = defineComponent({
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
  render: PostHeader,
});
