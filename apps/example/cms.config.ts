import { defineCollection, defineConfig } from "@bramdenelzen/ded-cms";
import { components } from "@/components/cms";

export default defineConfig({
  components,

  // Collections owned by developers. Stored in Postgres, hidden from the admin.
  collections: [
    defineCollection({
      slug: "contact-messages",
      name: "Contact messages",
      admin: "inbox",
      fields: {
        name: { type: "text", required: true },
        email: { type: "text", required: true },
        message: { type: "textarea" },
      },
    }),
  ],

  // White-label the admin for this client.
  admin: {
    name: "Example CMS",
    login: { tagline: "Edit the Example website." },
    // theme: { brand: "#0a0a0a", radius: "6px", font: "Inter" },
  },

  siteUrl: process.env.SITE_URL,
});
