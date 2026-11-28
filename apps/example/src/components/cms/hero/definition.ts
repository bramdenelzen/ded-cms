import { defineComponent, f } from "@bramdenelzen/ded-cms";
import { Hero } from "./component";

export const hero = defineComponent({
  name: "hero",
  label: "Hero",
  category: "Headers",
  description: "Big title at the top of a page, with optional image and buttons.",
  fields: {
    title: f.text({ required: true, default: "A clear headline" }),
    subtitle: f.textarea({ label: "Intro text" }),
    image: f.image(),
    primary: f.link({ label: "Main button" }),
    secondary: f.link({ label: "Second button" }),
    align: f.select({
      options: [
        { label: "Left", value: "left" },
        { label: "Centered", value: "center" },
      ],
      default: "left",
    }),
    theme: f.select({
      options: [
        { label: "Light", value: "light" },
        { label: "Dark", value: "dark" },
      ],
      default: "light",
    }),
  },
  examples: [
    {
      name: "Centered",
      props: {
        title: "Build pages without waiting on developers",
        subtitle: "Pick a component, drop it on the page, publish. That's it.",
        align: "center",
        primary: { label: "Get started", href: "/contact" },
        secondary: { label: "Read the blog", href: "/blog" },
      },
    },
    {
      name: "Dark",
      props: {
        title: "Launch week is here",
        subtitle: "Everything new in one place.",
        theme: "dark",
        primary: { label: "See what's new", href: "/blog" },
      },
    },
  ],
  render: Hero,
});
