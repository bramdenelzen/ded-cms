import { defineComponent, f } from "@bramdenelzen/ded-cms";
import { Text } from "./component";

export const text = defineComponent({
  name: "text",
  label: "Text",
  category: "Content",
  description: "Paragraphs, headings, lists and links.",
  fields: {
    body: f.richText({ default: "Write something **great**." }),
    width: f.select({
      options: [
        { label: "Readable", value: "readable" },
        { label: "Full width", value: "wide" },
      ],
      default: "readable",
    }),
  },
  examples: [
    {
      name: "Article",
      props: { body: "## A heading\n\nSome text with a [link](/) and a list:\n\n- One\n- Two\n- Three" },
    },
  ],
  render: Text,
});
