"use client";

import type { ReactNode } from "react";
import type { AdminUser } from "../shared/admin-pages";
import { Link, useAdmin as useAdminContext, type AdminCtx } from "./ui";

/** What a custom admin page can use from the admin around it. */
export interface AdminKit {
  /** The logged-in user (for showing things; the server already checked the page's role). */
  user: AdminUser;
  /** A short message at the bottom of the screen. `error: true` styles it as an error. */
  toast: AdminCtx["toast"];
  /**
   * Ask the user to confirm in the admin's own dialog (never `window.confirm`).
   * Resolves `true` when they confirm, `false` when they cancel, press Escape or click outside.
   */
  confirm: AdminCtx["confirm"];
}

/** The admin's user, toasts and confirm dialog, for client components on a custom admin page. */
export function useAdmin(): AdminKit {
  const { user, toast, confirm } = useAdminContext();
  return { user, toast, confirm };
}

/** A link to an admin URL: `to="orders/123"` goes to `/admin/orders/123`, without reloading the admin. */
export function AdminLink({ to, children, ...rest }: { to: string; children: ReactNode } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  return (
    <Link to={to} {...rest}>
      {children}
    </Link>
  );
}
