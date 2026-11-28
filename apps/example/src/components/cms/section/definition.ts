import { defineComponent, f } from "@bramdenelzen/ded-cms";
import { Section } from "./component";

export const section = defineComponent({
  name: "section",
  label: "Section",
  category: "Layout",
  description: "A full-width band with a background. Drop other components inside.",
  fields: {
    heading: f.text({ description: "Optional heading above the content." }),
    background: f.select({
      options: [
        { label: "White", value: "white" },
        { label: "Soft grey", value: "soft" },
        { label: "Dark", value: "dark" },
      ],
      default: "white",
    }),
    spacing: f.select({
      options: [
        { label: "Small", value: "small" },
        { label: "Medium", value: "medium" },
        { label: "Large", value: "large" },
      ],
      default: "medium",
    }),
  },
  slots: { content: { label: "Content" } },
  examples: [{ name: "Soft", props: { heading: "Why teams choose us", background: "soft" } }],
  render: Section,
});
