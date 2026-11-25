import type { CSSProperties } from "react";
import type { AdminTheme } from "./config";

/** CSS variables for a white-label admin theme. Put the result on the admin's <html style={...}>. */
export function themeStyle(theme: AdminTheme | undefined): CSSProperties {
  const s: Record<string, string> = {};
  if (theme?.brand) s["--brand"] = theme.brand;
  if (theme?.brandForeground) s["--brand-foreground"] = theme.brandForeground;
  if (theme?.radius) s["--radius"] = theme.radius;
  if (theme?.font) s["--font-sans"] = `${theme.font}, ui-sans-serif, system-ui, sans-serif`;
  return s as CSSProperties;
}
