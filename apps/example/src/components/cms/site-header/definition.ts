import { defineComponent, f, type MenuItem } from "@bramdenelzen/ded-cms";
import { SiteHeader } from "./component";

const item = (label: string, href: string, children: MenuItem[] = []): MenuItem => ({ id: `${label}-${href}`, label, href, children });

const sampleMenu: MenuItem[] = [
  item("Home", "/"),
  item("Products", "", [
    item("Software", "/products/software", [item("Editor", "/products/software/editor"), item("Analytics", "/products/software/analytics")]),
    item("Services", "/products/services"),
  ]),
  item("Blog", "/blog"),
];

export const siteHeader = defineComponent({
  name: "site-header",
  label: "Site header",
  category: "Header and footer",
  description: "Logo, navigation with dropdown menus, and a button. Put it in the site layout.",
  fields: {
    siteName: f.text({ label: "Site name", description: "Shown when there is no logo.", default: "Northwind" }),
    logo: f.image(),
    menu: f.menu({ label: "Navigation", depth: 3 }),
    cta: f.link({ label: "Button" }),
    sticky: f.boolean({ label: "Stay at the top while scrolling", default: true }),
  },
  allowIn: { slots: false },
  examples: [{ name: "With dropdowns", props: { siteName: "Northwind", menu: sampleMenu, cta: { label: "Contact", href: "/" } } }],
  render: SiteHeader,
});
