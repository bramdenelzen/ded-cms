import type { MetadataRoute } from "next";
import { cms } from "@/cms";
import { siteOrigin } from "@/lib/origin";

// Built from the database on each request, so newly published posts show up right away
// (and the production build doesn't need a database).
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return cms.sitemap({ baseUrl: await siteOrigin() });
}
