import { defineComponent, f } from "@bramdenelzen/ded-cms";
import { SiteFooter } from "./component";

export const siteFooter = defineComponent({
  name: "site-footer",
  label: "Site footer",
  category: "Header and footer",
  description: "Columns of links and a line of small print. Put it in the site layout.",
  fields: {
    columns: f.menu({
      label: "Link columns",
      depth: 2,
      description: "Each top-level item is a column heading; the items in its dropdown are the column's links.",
    }),
    smallPrint: f.text({ label: "Small print", placeholder: "© 2026 Your company" }),
  },
  allowIn: { slots: false },
  examples: [
    {
      name: "Two columns",
      props: {
        columns: [
          { id: "a", label: "Company", href: "", children: [{ id: "a1", label: "About", href: "/", children: [] }] },
          { id: "b", label: "Resources", href: "", children: [{ id: "b1", label: "Blog", href: "/blog", children: [] }] },
        ],
        smallPrint: "© 2026 Northwind",
      },
    },
  ],
  render: SiteFooter,
});
