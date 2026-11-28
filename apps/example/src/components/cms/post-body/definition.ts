import { defineComponent, f } from "@bramdenelzen/ded-cms";
import { PostBody } from "./component";

export const postBody = defineComponent({
  name: "post-body",
  label: "Article body",
  category: "Blog",
  description: "The text of an article.",
  fields: { body: f.richText() },
  examples: [{ name: "Text", props: { body: "The article text goes here.\n\n## A subheading\n\nMore text." } }],
  render: PostBody,
});
