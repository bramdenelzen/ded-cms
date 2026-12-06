import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TableHTMLAttributes, TextareaHTMLAttributes } from "react";

/*
 * Markup-only building blocks of the admin. No hooks and no "use client", so they render in Server
 * Components (custom admin pages) as well as in the admin's own client views. Everything is styled by
 * admin.css through the semantic --cms-* variables, so white-label themes and dark mode apply.
 */

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

/** Space between items, in steps of the admin's spacing scale (--cms-space-N). */
export type Gap = 1 | 2 | 3 | 4 | 6 | 8;
const gapStyle = (gap: Gap | undefined) => (gap ? { gap: `var(--cms-space-${gap})` } : undefined);

/** The content column of an admin view, with the standard width and spacing. `wide` drops the max width. */
export function Page({ wide, children }: { wide?: boolean; children: ReactNode }) {
  return (
    <div className="page" data-wide={wide || undefined}>
      {children}
    </div>
  );
}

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

/** A surface. With `title` (and `actions`) it gets a header; `padded={false}` for a table or list edge to edge. */
export function Card({
  title,
  actions,
  padded = true,
  children,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  padded?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="card">
      {(title || actions) && (
        <div className="card-header">
          {title ? <h2>{title}</h2> : <span />}
          {actions && <div className="row">{actions}</div>}
        </div>
      )}
      {padded ? <div className="card-body">{children}</div> : children}
    </section>
  );
}

/** Items in a column. */
export function Stack({ gap, children }: { gap?: Gap; children: ReactNode }) {
  return (
    <div className="stack" style={gapStyle(gap)}>
      {children}
    </div>
  );
}

/** Items in a row, vertically centred. `wrap` lets them flow onto more lines. */
export function Row({ gap, wrap, children }: { gap?: Gap; wrap?: boolean; children: ReactNode }) {
  return (
    <div className={cx("row", wrap && "wrap")} style={gapStyle(gap)}>
      {children}
    </div>
  );
}

/** Equal columns that drop to fewer on narrow screens. For stat tiles or cards side by side. */
export function Grid({ min = 200, children }: { min?: number; children: ReactNode }) {
  return (
    <div className="kit-grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(${min}px, 100%), 1fr))` }}>
      {children}
    </div>
  );
}

/** A number with a label, for overviews. */
export function Stat({ label, value, hint }: { label: ReactNode; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="card kit-stat">
      <span className="kit-stat-label">{label}</span>
      <span className="kit-stat-value">{value}</span>
      {hint && <span className="kit-stat-hint">{hint}</span>}
    </div>
  );
}

export type Tone = "neutral" | "success" | "warning" | "danger";

/** A short status label. */
export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx("badge", tone === "neutral" ? "plain" : `tone-${tone}`)}>{children}</span>;
}

/** A message box. `tone="danger"` for errors. */
export function Notice({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <div className={cx("notice", tone === "danger" ? "error" : tone !== "neutral" && `tone-${tone}`)} role={tone === "danger" ? "alert" : undefined}>
      {children}
    </div>
  );
}

/** A table in the admin's style. Write `<thead>`, `<tbody>`, `<tr>` yourself; put it in `<Card padded={false}>`. */
export function Table({ className, ...rest }: TableHTMLAttributes<HTMLTableElement>) {
  return <table className={cx("table", className)} {...rest} />;
}

/** A text input. Pair it with `FormField` for a label. */
export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx("input", className)} {...rest} />;
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx("textarea", className)} {...rest} />;
}

export function Select({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cx("select", className)} {...rest} />;
}

/** A date and time in the reader's locale, e.g. "5 Dec 2026, 14:03". Empty for no date. */
export function formatDate(iso: string | null | undefined) {
  if (!iso) return "";
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
