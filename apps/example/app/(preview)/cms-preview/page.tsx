"use client";

import { PreviewRoot } from "@bramdenelzen/ded-cms/preview";
import { components } from "@/components/cms";

/**
 * The editor's live canvas and the gallery thumbnails render here, inside the site CSS.
 * This file has to live in the app: it is the client bundle that contains your components.
 */
export default function PreviewPage() {
  return <PreviewRoot components={components} />;
}
