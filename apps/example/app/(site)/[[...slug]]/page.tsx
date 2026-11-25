import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { cms } from "@/cms";

// Pages are read from Postgres on each request, so a publish shows up immediately.
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return cms.metadata((await params).slug);
}

export default async function SitePage({ params }: Props) {
  const page = await cms.renderPage((await params).slug);
  if (!page) notFound();
  return page;
}
