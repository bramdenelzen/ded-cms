#!/usr/bin/env node
/**
 * Fill an empty install with demo content through the CMS API:
 * an admin user, a site layout (header with a three-level menu, footer), a blog with three posts
 * and a template, a home page and a blog page.
 *
 *   pnpm seed                       # app on http://localhost:3000
 *   BASE_URL=http://app:3000 pnpm seed
 *
 * Admin login: SEED_EMAIL / SEED_PASSWORD (default admin@example.com / admin12345).
 */
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const EMAIL = process.env.SEED_EMAIL ?? "admin@example.com";
const PASSWORD = process.env.SEED_PASSWORD ?? "admin12345";
let cookie = "";

async function call(method, path, body) {
  const res = await fetch(`${BASE}/api/cms/${path}`, {
    method,
    headers: { "content-type": "application/json", "x-ded-cms": "1", cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${data?.error ?? ""}`);
  return data;
}

const id = () => Math.random().toString(16).slice(2, 10) + Math.random().toString(16).slice(2, 10);
const node = (type, props, slots) => ({ id: id(), type, props, ...(slots ? { slots } : {}) });

async function main() {
  const me = await call("GET", "auth/me");
  if (me.needsSetup) {
    await call("POST", "auth/setup", { email: EMAIL, password: PASSWORD, name: "Admin" });
    console.log(`Created admin ${EMAIL}`);
  } else {
    await call("POST", "auth/login", { email: EMAIL, password: PASSWORD });
  }

  const existing = await call("GET", "collections");
  if (existing.some((c) => c.slug === "blog")) {
    console.log("Demo content already exists, nothing to do.");
    return;
  }

  // Blog collection
  await call("POST", "collections", {
    slug: "blog",
    name: "Blog posts",
    fields: [
      { key: "title", label: "Title", type: "text", required: true },
      { key: "excerpt", label: "Excerpt", type: "textarea" },
      { key: "date", label: "Date", type: "date" },
      { key: "category", label: "Category", type: "select", options: [{ label: "News", value: "news" }, { label: "Guides", value: "guides" }] },
      { key: "cover", label: "Cover image", type: "image" },
      { key: "body", label: "Body", type: "richText" },
    ],
  });
  await call("PATCH", "collections/blog", { basePath: "/blog", titleField: "title" });
  const posts = [
    ["Introducing our new website", "We rebuilt everything so the team can publish faster.", "2026-11-20", "news"],
    ["How to plan a landing page", "A simple checklist for pages that convert.", "2026-11-12", "guides"],
    ["Five lessons from launch week", "What went well, and what we'd do differently.", "2026-11-03", "news"],
  ];
  for (const [title, excerpt, date, category] of posts) {
    await call("POST", "collections/blog/entries", {
      publish: true,
      data: { title, excerpt, date, category, body: `${excerpt}\n\n## Why it matters\n\nThis is demo content created by the seed script.` },
    });
  }

  // Template page for every blog post
  const template = await call("POST", "collections/blog/template");
  await call("PATCH", `pages/${template.id}`, {
    draft: {
      seo: {},
      nodes: [
        node("post-header", { title: { $bind: "title" }, date: { $bind: "date" }, intro: { $bind: "excerpt" }, cover: { $bind: "cover" } }),
        node("post-body", { body: { $bind: "body" } }),
        node("cta", { title: "Like what you read?", text: "Get in touch with the team.", link: { label: "Contact us", href: "/" } }),
      ],
    },
  });
  await call("POST", `pages/${template.id}/publish`);

  // Home page
  const home = await call("POST", "pages", { title: "Home", path: "/" });
  await call("PATCH", `pages/${home.id}`, {
    draft: {
      seo: { title: "Northwind: pages without the wait", description: "Demo site for ded-cms." },
      nodes: [
        node("hero", {
          title: "Build pages without waiting on developers",
          subtitle: "Pick a component, drop it on the page, publish. That's it.",
          align: "center",
          theme: "light",
          primary: { label: "Read the blog", href: "/blog" },
        }),
        node("section", { heading: "Why teams choose Northwind", background: "soft", spacing: "medium" }, {
          content: [
            node("features", {
              items: [
                { title: "Fast", text: "Pages load in a blink." },
                { title: "Flexible", text: "Rearrange anything without code." },
                { title: "Safe", text: "Drafts stay private until you publish." },
              ],
            }),
          ],
        }),
        node("section", { heading: "Latest posts", background: "white", spacing: "medium" }, {
          content: [node("post-list", { posts: { collection: "blog", limit: 3, sort: { field: "date", dir: "desc" } }, layout: "grid", emptyText: "No posts yet." })],
        }),
        node("cta", { title: "Ready to start?", text: "Talk to us today.", link: { label: "Contact us", href: "/" } }),
      ],
    },
  });
  await call("POST", `pages/${home.id}/publish`);

  // Blog overview
  const blog = await call("POST", "pages", { title: "Blog", path: "/blog" });
  await call("PATCH", `pages/${blog.id}`, {
    draft: {
      seo: {},
      nodes: [
        node("hero", { title: "Blog", subtitle: "News and guides from the team.", align: "left", theme: "light" }),
        node("post-list", { posts: { collection: "blog", limit: 12, sort: { field: "date", dir: "desc" } }, layout: "grid", emptyText: "No posts yet." }),
      ],
    },
  });
  await call("POST", `pages/${blog.id}/publish`);

  // Site layout: header and footer around every page
  const menu = (label, href, children = []) => ({ id: id(), label, href, children });
  const layout = await call("POST", "pages/layout");
  const outlet = layout.draft.nodes.find((n) => n.type === "$content");
  await call("PATCH", `pages/${layout.id}`, {
    draft: {
      seo: {},
      nodes: [
        node("site-header", {
          siteName: "Northwind",
          sticky: true,
          cta: { label: "Contact", href: "/" },
          menu: [
            menu("Home", "/"),
            menu("Product", "", [
              menu("Features", "/", [menu("Visual editor", "/"), menu("Collections", "/blog"), menu("Media library", "/")]),
              menu("Guides", "/blog", [menu("Plan a landing page", "/blog/how-to-plan-a-landing-page"), menu("Launch lessons", "/blog/five-lessons-from-launch-week")]),
              menu("Pricing", "/"),
            ]),
            menu("Blog", "/blog"),
          ],
        }),
        outlet,
        node("site-footer", {
          smallPrint: "© 2026 Northwind. Built with ded-cms.",
          columns: [
            menu("Product", "", [menu("Features", "/"), menu("Pricing", "/")]),
            menu("Resources", "", [menu("Blog", "/blog"), menu("Guides", "/blog")]),
          ],
        }),
      ],
    },
  });
  await call("POST", `pages/${layout.id}/publish`);

  console.log(`Seeded demo content. Log in at ${BASE}/admin with ${EMAIL} / ${PASSWORD}`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
