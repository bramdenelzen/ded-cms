import type { ComponentType, ReactNode } from "react";

/** Admin roles, lowest first. */
export type AdminRole = "viewer" | "editor" | "admin";
const ROLES: readonly AdminRole[] = ["viewer", "editor", "admin"];

/** The logged-in admin user, as a custom admin page receives it. */
export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
}

/** Props of a custom admin page component. */
export interface AdminPageProps {
  /** The logged-in user. Core has checked their role before rendering the page. */
  user: AdminUser;
  /** URL segments after the page's own path: `/admin/orders/123` on page "orders" gives `["123"]`. */
  path: string[];
  /** The URL's query string, as Next.js passes it to a page. */
  searchParams: Record<string, string | string[] | undefined>;
}

/** A custom admin page component. It may be an async Server Component. */
export type AdminPageComponent = ComponentType<AdminPageProps> | ((props: AdminPageProps) => Promise<ReactNode>);

/**
 * A page the developer adds to the admin panel (`admin.pages` in `cms.config.ts`).
 * Core renders it inside the admin shell, and only after it checked the session and role on the server.
 */
export interface AdminPageDefinition {
  /**
   * URL below `/admin`: `"orders"` serves `/admin/orders` and everything under it. Lowercase
   * segments of letters, digits and dashes, separated by `/`. Built-in sections are reserved.
   */
  path: string;
  /** Name in the sidebar. */
  label: string;
  /** Sidebar icon, any React element (e.g. a lucide-react icon). */
  icon?: ReactNode;
  /** Sidebar heading. Pages with the same group are listed together; without one, the page sits below Media. */
  group?: string;
  /** Lowest role that may open the page. Default "admin". */
  role?: AdminRole;
  /** "fullscreen" drops the sidebar, like the page editor. Default "shell". */
  layout?: "shell" | "fullscreen";
  /** Leave the page out of the sidebar (it still works by URL, e.g. a detail page you link to). */
  hidden?: boolean;
  /**
   * Loads the page component: `() => import("./src/admin/orders")` (its default export).
   * A lazy import, because the page usually imports `cms` from `src/cms.ts`, which imports this config:
   * a static import would be a cycle.
   */
  load: () => Promise<{ default: AdminPageComponent }>;
}

/** Everything about a custom page except its loader: what the admin's browser code needs. */
export type AdminPageMeta = Omit<AdminPageDefinition, "load">;

/** First URL segments the admin uses itself. A custom page can't start with one. */
export const RESERVED_ADMIN_PATHS = ["pages", "collections", "inbox", "media", "users", "health", "account"] as const;

const PATH_RE = /^[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*)*$/;

/** Throws on a page list the admin can't serve unambiguously. Called by `defineConfig`. */
export function validateAdminPages(pages: AdminPageDefinition[] | undefined): void {
  const seen = new Set<string>();
  for (const p of pages ?? []) {
    const where = `ded-cms: admin page "${p?.path}"`;
    if (typeof p?.path !== "string" || !PATH_RE.test(p.path)) {
      throw new Error(`${where}: path must be lowercase segments of letters, digits and dashes, like "orders" or "shop/orders"`);
    }
    if ((RESERVED_ADMIN_PATHS as readonly string[]).includes(p.path.split("/")[0])) {
      throw new Error(`${where}: "${p.path.split("/")[0]}" is a built-in admin section`);
    }
    if (seen.has(p.path)) throw new Error(`${where}: listed twice`);
    seen.add(p.path);
    if (!p.label) throw new Error(`${where}: label is required`);
    if (p.role !== undefined && !ROLES.includes(p.role)) throw new Error(`${where}: role must be viewer, editor or admin`);
    if (typeof p.load !== "function") throw new Error(`${where}: load must be a function, like () => import("./src/admin/page")`);
  }
}

/**
 * The custom page for admin URL segments (after `/admin`), with the segments below it.
 * The longest path wins, so "shop" and "shop/orders" can both exist.
 */
export function matchAdminPage<P extends { path: string }>(
  pages: readonly P[] | undefined,
  segments: string[],
): { page: P; rest: string[] } | null {
  let best: { page: P; rest: string[] } | null = null;
  let bestLen = 0;
  for (const page of pages ?? []) {
    const own = page.path.split("/");
    if (own.length > segments.length || own.length <= bestLen) continue;
    if (own.every((s, i) => segments[i] === s)) {
      best = { page, rest: segments.slice(own.length) };
      bestLen = own.length;
    }
  }
  return best;
}

/** Whether `role` may open a page that needs `needed` (default "admin"). */
export function roleAllows(role: AdminRole, needed: AdminRole = "admin"): boolean {
  return ROLES.indexOf(role) >= ROLES.indexOf(needed);
}

/** The serializable part of the page list, for the admin's browser code. */
export function toAdminPageMeta(pages: AdminPageDefinition[] | undefined): AdminPageMeta[] {
  return (pages ?? []).map(({ load: _load, ...meta }) => meta);
}
