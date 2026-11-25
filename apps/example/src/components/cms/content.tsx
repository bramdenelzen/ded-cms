import { defineComponent, f } from "@ded-cms/core";
import { RichText } from "@ded-cms/core/render";

export const Text = defineComponent({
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
      props: {
        body: "## A heading\n\nSome text with a [link](/) and a list:\n\n- One\n- Two\n- Three",
      },
    },
  ],
  render: ({ body, width }) => (
    <div className="container">
      <RichText value={body} className={`prose${width === "wide" ? " wide" : ""}`} />
    </div>
  ),
});

export const Picture = defineComponent({
  name: "picture",
  label: "Image",
  category: "Content",
  fields: {
    image: f.image({ required: true }),
    caption: f.text(),
    rounded: f.boolean({ default: true }),
  },
  render: ({ image, caption, rounded }) =>
    image ? (
      <figure className={`container figure${rounded ? " rounded" : ""}`} style={{ margin: "32px auto" }}>
        <img src={image.url} alt={image.alt} width={image.width ?? undefined} height={image.height ?? undefined} />
        {caption && <figcaption>{caption}</figcaption>}
      </figure>
    ) : null,
});

export const Features = defineComponent({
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
  render: ({ items }) => (
    <div className="container features">
      {items.map((it, i) => (
        <div className="feature" key={i}>
          <h3>{it.title}</h3>
          {it.text && <p>{it.text}</p>}
        </div>
      ))}
    </div>
  ),
});

export const CallToAction = defineComponent({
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
  render: ({ title, text, link }) => (
    <div className="container" style={{ margin: "48px auto" }}>
      <div className="cta">
        <div>
          <h2 style={{ margin: 0 }}>{title}</h2>
          {text && <p>{text}</p>}
        </div>
        {link?.href && (
          <a className="button" href={link.href} target={link.newTab ? "_blank" : undefined}>
            {link.label}
          </a>
        )}
      </div>
    </div>
  ),
});

export const Faq = defineComponent({
  name: "faq",
  label: "FAQ",
  category: "Content",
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
  render: ({ items }) => (
    <div className="container faq prose">
      {items.map((it, i) => (
        <details key={i}>
          <summary>{it.question}</summary>
          {it.answer && <p>{it.answer}</p>}
        </details>
      ))}
    </div>
  ),
});
