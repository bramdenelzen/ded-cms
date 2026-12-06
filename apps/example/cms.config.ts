import { defineCollection, defineConfig } from "@bramdenelzen/ded-cms";
import { components } from "@/components/cms";
import { ContactDetail } from "@/inbox/contact-detail";
import { BugReportDetail } from "@/inbox/bug-report-detail";
import { migrations } from "./migrations";

export default defineConfig({
  components,

  // Content migrations, one file each in migrations/ (`pnpm ded-cms migration:new <name>`).
  // `ded-cms migrate` runs them in the build; see "Changing a component after launch" in AGENTS.md.
  migrations,

  // Collections owned by developers. Stored in Postgres; hidden from the admin unless they are an inbox.
  collections: [
    defineCollection({
      slug: "contact-messages",
      name: "Contact messages",
      admin: "inbox",
      inbox: { title: "name", preview: "message", detail: ContactDetail },
      fields: {
        name: { type: "text", required: true },
        email: { type: "text", required: true },
        message: { type: "textarea" },
      },
    }),
    // Written by server code, e.g. an error reporter: cms.createEntry("bug-reports", {...}).
    defineCollection({
      slug: "bug-reports",
      name: "Bug reports",
      admin: "inbox",
      inbox: { title: "summary", preview: "page", detail: BugReportDetail },
      fields: {
        summary: { type: "text", required: true },
        page: { type: "text" },
        browser: { type: "text" },
        stack: { type: "textarea" },
      },
    }),
  ],

  // White-label the admin for this client.
  admin: {
    name: "Example CMS",
    login: { tagline: "Edit the Example website." },
    // Pages the developers add to the admin. Core checks the login and role before rendering them.
    pages: [
      {
        path: "bug-overview",
        label: "Bug overview",
        group: "Tools",
        role: "editor",
        // Lazy, because the page imports `cms`, which imports this file.
        load: () => import("@/admin/bug-overview"),
      },
    ],
    // theme: { brand: "#0a0a0a", radius: "6px", font: "Inter" },
  },

  siteUrl: process.env.SITE_URL,
});
