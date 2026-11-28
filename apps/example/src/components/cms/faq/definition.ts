import { defineComponent, f } from "@bramdenelzen/ded-cms";
import { Faq } from "./component";

export const faq = defineComponent({
  name: "faq",
  label: "FAQ",
  category: "Content",
  description: "Questions that open to show the answer.",
  fields: {
    items: f.list({
      itemLabel: "question",
      fields: { question: f.text({ required: true }), answer: f.textarea() },
    }),
  },
  examples: [
    {
      name: "Two questions",
      props: {
        items: [
          { question: "Can I edit pages myself?", answer: "Yes, with the visual editor." },
          { question: "Do I need a developer?", answer: "Only for brand new components." },
        ],
      },
    },
  ],
  render: Faq,
});
