"use client";

import { Slot } from "@radix-ui/react-slot";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  use,
  useRef,
  useState,
  useSyncExternalStore,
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
  /**
   * Ask the marketer to confirm in an in-app dialog (never the browser's `window.confirm`).
   * Resolves `true` when they confirm and `false` when they cancel, press Escape or click outside.
   */
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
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
  role = "dialog",
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  /** `alertdialog` for a question that interrupts the marketer, such as a confirmation. */
  role?: "dialog" | "alertdialog";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const bodyId = useId();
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
      <div
        className={`dialog${wide ? " wide" : ""}`}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={role === "alertdialog" ? bodyId : undefined}
        ref={ref}
      >
        <div className="dialog-header">
          <h2 id={titleId}>{title}</h2>
          <Button variant="ghost" icon size="sm" onClick={onClose} aria-label="Close" data-close>
            <X />
          </Button>
        </div>
        <div className="dialog-body" id={bodyId}>
          {children}
        </div>
        {footer && <div className="dialog-footer">{footer}</div>}
      </div>
    </div>
  );
}

/* ---------- Confirm ---------- */

export interface ConfirmOptions {
  /** The question, e.g. `Delete “Home”?`. Also the dialog's accessible name. */
  title: string;
  /** What happens if they confirm. */
  message?: ReactNode;
  /** Label of the confirm button. Name the action ("Delete page"), not "OK". Default "Confirm". */
  confirmLabel?: string;
  /** Default "Cancel". */
  cancelLabel?: string;
  /** Style the confirm button as destructive. */
  danger?: boolean;
}

type PendingConfirm = ConfirmOptions & { id: number; resolve: (ok: boolean) => void };

/**
 * The open confirmation, outside React so `confirm()` can be awaited from any handler.
 * One question at a time: asking a new one answers the open one with `false`.
 */
export function createConfirmStore() {
  let current: PendingConfirm | null = null;
  let n = 0;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  return {
    get: () => current,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    request(opts: ConfirmOptions): Promise<boolean> {
      current?.resolve(false);
      return new Promise<boolean>((resolve) => {
        current = { ...opts, id: ++n, resolve };
        emit();
      });
    },
    answer(ok: boolean) {
      const c = current;
      if (!c) return;
      current = null;
      c.resolve(ok);
      emit();
    },
  };
}
export type ConfirmStore = ReturnType<typeof createConfirmStore>;

export function ConfirmDialog({ options, onAnswer }: { options: ConfirmOptions; onAnswer: (ok: boolean) => void }) {
  const cancel = useCallback(() => onAnswer(false), [onAnswer]);
  return (
    <Dialog
      role="alertdialog"
      title={options.title}
      onClose={cancel}
      footer={
        <>
          {/* Cancel comes first, so it has the focus when the dialog opens: Enter never destroys by accident. */}
          <Button onClick={cancel}>{options.cancelLabel ?? "Cancel"}</Button>
          <Button variant={options.danger ? "danger" : "primary"} onClick={() => onAnswer(true)}>
            {options.confirmLabel ?? "Confirm"}
          </Button>
        </>
      }
    >
      {options.message && <p className="dialog-message">{options.message}</p>}
    </Dialog>
  );
}

/** `confirm()` for the admin context, and the dialog to render once near the root. */
export function useConfirm() {
  const [store] = useState(createConfirmStore);
  const current = useSyncExternalStore(store.subscribe, store.get, () => null);
  // A question still open when the admin unmounts counts as cancelled, so no caller waits forever.
  useEffect(() => () => store.answer(false), [store]);
  const view = current ? <ConfirmDialog key={current.id} options={current} onAnswer={store.answer} /> : null;
  return { confirm: store.request, view };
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
type LoadResult<T> = { data: T; error: null } | { data: null; error: string };

/**
 * First loads of views that are mounting, keyed by request. A component that suspends on its
 * first render loses its state, so the request has to live outside it until the render commits.
 * Entries are removed on commit; one left behind (the marketer navigated away first) is dropped
 * once it is a few seconds old, so a later visit fetches fresh data.
 */
const firstLoads = new Map<string, { promise: Promise<LoadResult<unknown>>; settledAt?: number }>();

function settle<T>(fn: () => Promise<T>): Promise<LoadResult<T>> {
  return Promise.resolve()
    .then(fn)
    .then(
      (data) => ({ data, error: null }),
      (e: any) => ({ data: null, error: e?.message ?? "Failed to load" }),
    );
}

function firstLoad<T>(key: string, fn: () => Promise<T>): Promise<LoadResult<T>> {
  let entry = firstLoads.get(key);
  if (entry?.settledAt && Date.now() - entry.settledAt > 3000) entry = undefined;
  if (!entry) {
    const created: { promise: Promise<LoadResult<unknown>>; settledAt?: number } = { promise: settle(fn) };
    created.promise.then(() => (created.settledAt = Date.now()));
    firstLoads.set(key, created);
    entry = created;
  }
  return entry.promise as Promise<LoadResult<T>>;
}

/**
 * Data for a view. `key` identifies the request (usually its API path); a new key loads again.
 *
 * The first load suspends, so a view only appears once its data is there. Admin navigation runs
 * in a transition, so React keeps the previous view on screen meanwhile instead of showing an
 * empty view that fills in a few frames later (which read as flicker). Later loads (a new search,
 * `reload()`) keep the current data and set `loading`.
 */
export function useLoad<T>(key: string, fn: () => Promise<T>) {
  // A suspended first render keeps no refs, so this reads `firstLoads` until the view commits;
  // after that the ref holds the settled promise and `use` returns at once.
  const firstRef = useRef<Promise<LoadResult<T>> | null>(null);
  firstRef.current ??= firstLoad(key, fn);
  const first = use(firstRef.current);
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean; key: string }>(() => ({
    data: first.data,
    error: first.error,
    loading: false,
    key,
  }));
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const latest = useRef(key);
  latest.current = key;

  useEffect(() => {
    firstLoads.delete(state.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reload = useCallback(async () => {
    const forKey = latest.current;
    setState((s) => ({ ...s, loading: true }));
    const r = await settle(fnRef.current);
    if (latest.current !== forKey) return; // a newer key took over
    setState({ data: r.data, error: r.error, loading: false, key: forKey });
  }, []);

  useEffect(() => {
    if (key !== state.key) reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return {
    data: state.data,
    error: state.error,
    loading: state.loading,
    reload,
    setData: (d: T) => setState({ data: d, error: null, loading: false, key: latest.current }),
  };
}

export function formatDate(iso: string | null | undefined) {
  if (!iso) return "";
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
