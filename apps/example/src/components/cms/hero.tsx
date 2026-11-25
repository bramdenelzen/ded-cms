import { defineComponent, f } from "@ded-cms/core";

export const Hero = defineComponent({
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
  render: ({ title, subtitle, image, primary, secondary, align, theme }) => (
    <section className={`hero ${theme} ${align === "center" ? "center" : ""}`}>
      <div className={`container hero-inner${image && align !== "center" ? " with-image" : ""}`}>
        <div>
          <h1>{title}</h1>
          {subtitle && <p className="lead">{subtitle}</p>}
          {(primary?.href || secondary?.href) && (
            <div className="hero-actions">
              {primary?.href && (
                <a className="button" href={primary.href} target={primary.newTab ? "_blank" : undefined}>
                  {primary.label}
                </a>
              )}
              {secondary?.href && (
                <a className="button secondary" href={secondary.href} target={secondary.newTab ? "_blank" : undefined}>
                  {secondary.label}
                </a>
              )}
            </div>
          )}
        </div>
        {image && <img src={image.url} alt={image.alt} width={image.width ?? undefined} height={image.height ?? undefined} />}
      </div>
    </section>
  ),
});
