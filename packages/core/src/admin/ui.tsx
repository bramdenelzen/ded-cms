"use client";

import { Slot } from "@radix-ui/react-slot";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import NextLink from "next/link";
import { X } from "lucide-react";
import type { AdminMeta } from "../shared/config";
import type { Collection, Inbox, User } from "./api";

/* ---------- App context ---------- */

export interface AdminCtx {
  meta: AdminMeta;
  user: User;
  setUser: (u: User | null) => void;
  collections: Collection[];
  refreshCollections: () => Promise<void>;
  /** Code collections shown as an inbox, with unread counts. */
  inboxes: Inbox[];
  refreshInboxes: () => Promise<void>;
  toast: (message: string, opts?: { error?: boolean; action?: { label: string; run: () => void } }) => void;
}
export const Ctx = createContext<AdminCtx | null>(null);
export function useAdmin(): AdminCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAdmin outside admin");
  return c;
}

export const BASE = "/admin";
export const href = (p = "") => `${BASE}${p ? "/" + p.replace(/^\//, "") : ""}`;

export function Link({ to, children, ...rest }: { to: string; children: ReactNode } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  return (
    <NextLink href={href(to)} {...rest}>
      {children}
    </NextLink>
  );
}

/* ---------- Toasts ---------- */

type ToastItem = { id: number; message: string; error?: boolean; action?: { label: string; run: () => void } };

export function useToasts() {
  const [items, setItems] = useState<ToastItem[]>([]);
  const toast = useCallback<AdminCtx["toast"]>((message, opts) => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs, { id, message, ...opts }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), opts?.action ? 7000 : 4000);
  }, []);
  const view = (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast${t.error ? " error" : ""}`}>
          <span>{t.message}</span>
          {t.action && (
            <button
              onClick={() => {
                t.action!.run();
                setItems((xs) => xs.filter((x) => x.id !== t.id));
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
  return { toast, view };
}

/* ---------- Buttons ---------- */

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "ghost" | "danger" | "default";
  size?: "sm" | "md";
  /** Square button that holds only an icon. Give it an `aria-label`. */
  icon?: boolean;
  /**
   * Render the single child element (a link, a router Link…) with the button's styles and
   * props instead of a `<button>`, like Radix's `asChild`: `<Button asChild><a href="…">Reply</a></Button>`.
   */
  asChild?: boolean;
};
export function Button({ variant = "default", size = "md", icon, asChild, className = "", ...rest }: ButtonProps) {
  const cls = [
    "btn",
    variant !== "default" && `btn-${variant}`,
    size === "sm" && "btn-sm",
    icon && "btn-icon",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  if (asChild) return <Slot className={cls} {...rest} />;
  return <button type="button" className={cls} {...rest} />;
}

/* ---------- Form bits ---------- */

export function FormField({
  label,
  required,
  help,
  error,
  children,
  htmlFor,
  aside,
}: {
  label: ReactNode;
  required?: boolean;
  help?: ReactNode;
  error?: string | null;
  children: ReactNode;
  htmlFor?: string;
  aside?: ReactNode;
}) {
  return (
    <div className="field">
      <div className="row">
        <label className="field-label" htmlFor={htmlFor}>
          {label}
          {required && (
            <span className="req" aria-hidden>
              *
            </span>
          )}
        </label>
        <span className="spacer" />
        {aside}
      </div>
      {children}
      {help && <span className="field-help">{help}</span>}
      {error && <span className="field-error">{error}</span>}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      onClick={() => onChange(!checked)}
    />
  );
}

export function useFieldId() {
  return useId();
}

/* ---------- Dialog ---------- */

export function Dialog({
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>("input, select, textarea, button:not([data-close])");
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && ref.current) {
        const els = ref.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        if (!els.length) return;
        const a = els[0],
          b = els[els.length - 1];
        if (e.shiftKey && document.activeElement === a) {
          e.preventDefault();
          b.focus();
        } else if (!e.shiftKey && document.activeElement === b) {
          e.preventDefault();
          a.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`dialog${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref}>
        <div className="dialog-header">
          <h2 id={titleId}>{title}</h2>
          <Button variant="ghost" icon size="sm" onClick={onClose} aria-label="Close" data-close>
            <X />
          </Button>
        </div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-footer">{footer}</div>}
      </div>
    </div>
  );
}

/* ---------- Misc ---------- */

export function StatusBadge({ status }: { status: "draft" | "published" | "changed" }) {
  const label = status === "draft" ? "Draft" : status === "published" ? "Published" : "Unpublished changes";
  return <span className={`badge ${status}`}>{label}</span>;
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      {icon}
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export function Loading() {
  return <div className="loading">Loading…</div>;
}

export function PageHeader({ crumbs, title, actions }: { crumbs?: ReactNode; title: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-header">
      <div>
        {crumbs && <div className="crumbs">{crumbs}</div>}
        <h1>{title}</h1>
      </div>
      {actions && <div className="row">{actions}</div>}
    </div>
  );
}

/** Load data from the API with loading and error state. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({
    data: null,
    error: null,
    loading: true,
  });
  const reload = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await fn();
      setState({ data, error: null, loading: false });
    } catch (e: any) {
      setState({ data: null, error: e?.message ?? "Failed to load", loading: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    reload();
  }, [reload]);
  return { ...state, reload, setData: (d: T) => setState({ data: d, error: null, loading: false }) };
}

export function formatDate(iso: string | null | undefined) {
  if (!iso) return "";
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
