import { defineComponent, f } from "@ded-cms/core";

/** A full-width band that holds other components. */
export const Section = defineComponent({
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
        { label: "Small", value: "32px" },
        { label: "Medium", value: "72px" },
        { label: "Large", value: "120px" },
      ],
      default: "72px",
    }),
  },
  slots: { content: { label: "Content" } },
  examples: [{ name: "Soft", props: { heading: "Why teams choose us", background: "soft" } }],
  render: ({ heading, background, spacing, slots }) => (
    <section className={`section ${background}`} style={{ ["--pad" as string]: spacing }}>
      <div className="container">
        {heading && <h2 className="section-heading">{heading}</h2>}
        {slots.content}
      </div>
    </section>
  ),
});

export const Columns = defineComponent({
  name: "columns",
  label: "Two columns",
  category: "Layout",
  description: "Place components side by side. Stacks on phones.",
  fields: {
    ratio: f.select({
      options: [
        { label: "Equal", value: "1fr 1fr" },
        { label: "Wide left", value: "2fr 1fr" },
        { label: "Wide right", value: "1fr 2fr" },
      ],
      default: "1fr 1fr",
    }),
  },
  slots: { left: { label: "Left" }, right: { label: "Right" } },
  allowIn: { root: false },
  render: ({ ratio, slots }) => (
    <div className="columns" style={{ ["--cols" as string]: ratio }}>
      <div>{slots.left}</div>
      <div>{slots.right}</div>
    </div>
  ),
});
