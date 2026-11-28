import { defineComponent, f } from "@bramdenelzen/ded-cms";
import { CallToAction } from "./component";

export const cta = defineComponent({
  name: "cta",
  label: "Call to action",
  category: "Content",
  description: "A colored banner with one button.",
  fields: {
    title: f.text({ required: true, default: "Ready to start?" }),
    text: f.textarea(),
    link: f.link({ default: { label: "Contact us", href: "/contact" } }),
  },
  examples: [{ name: "Default", props: { title: "Ready to start?", text: "Talk to us today.", link: { label: "Contact us", href: "/contact" } } }],
  render: CallToAction,
});
