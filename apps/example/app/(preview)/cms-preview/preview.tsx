"use client";

import { PreviewRoot } from "@ded-cms/core/preview";
import { components } from "@/components/cms";

export function Preview() {
  return <PreviewRoot components={components} />;
}
