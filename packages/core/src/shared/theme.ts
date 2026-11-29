import type { CSSProperties } from "react";
import type { AdminTheme } from "./config";

/**
 * Colour tokens of the admin, without the "--cms-color-" prefix. Defaults live in admin/admin.css
 * (a light set and a dark set); `theme.colors` overrides any of them.
 */
export const COLOR_TOKENS = [
  "brand",
  "brand-foreground",
  "background",
  "surface",
  "surface-muted",
  "border",
  "border-strong",
  "text",
  "text-muted",
  "danger",
  "danger-foreground",
  "success",
  "warning",
  "selection",
  "selection-foreground",
  "switch-thumb",
  "backdrop",
  "shadow",
] as const;

export type ColorToken = (typeof COLOR_TOKENS)[number];

/** Tokens the editor sends to the canvas, so its overlay (selection, empty slots) matches the admin. */
export const CANVAS_TOKENS = [
  "--cms-color-selection",
  "--cms-color-selection-foreground",
  "--cms-color-border-strong",
  "--cms-color-text-muted",
  "--cms-color-surface-muted",
  "--cms-font-sans",
] as const;

/** Inline CSS variables for a white-label admin theme. Put the result on the admin's <html style={...}>. */
export function themeStyle(theme: AdminTheme | undefined): CSSProperties {
  const s: Record<string, string> = {};
  for (const [token, value] of Object.entries(theme?.colors ?? {})) {
    if (value && (COLOR_TOKENS as readonly string[]).includes(token)) s[`--cms-color-${token}`] = value;
  }
  if (theme?.brand) s["--cms-color-brand"] = theme.brand;
  if (theme?.brandForeground) s["--cms-color-brand-foreground"] = theme.brandForeground;
  if (theme?.radius) s["--cms-radius"] = theme.radius;
  if (theme?.font) s["--cms-font-sans"] = `${theme.font}, ui-sans-serif, system-ui, sans-serif`;
  return s as CSSProperties;
}
