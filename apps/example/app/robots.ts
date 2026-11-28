import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/origin";

export const dynamic = "force-dynamic";

export default async function robots(): Promise<MetadataRoute.Robots> {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api/", "/cms-preview"] },
    sitemap: `${await siteOrigin()}/sitemap.xml`,
  };
}
