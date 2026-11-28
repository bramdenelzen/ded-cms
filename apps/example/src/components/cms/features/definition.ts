import { defineComponent, f } from "@bramdenelzen/ded-cms";
import { Features } from "./component";

export const features = defineComponent({
  name: "features",
  label: "Feature grid",
  category: "Content",
  description: "A grid of short points with a title and text.",
  fields: {
    items: f.list({
      itemLabel: "title",
      fields: { title: f.text({ required: true }), text: f.textarea() },
    }),
  },
  examples: [
    {
      name: "Three features",
      props: {
        items: [
          { title: "Fast", text: "Pages load in a blink." },
          { title: "Flexible", text: "Rearrange anything without code." },
          { title: "Safe", text: "Drafts stay private until you publish." },
        ],
      },
    },
  ],
  render: Features,
});
