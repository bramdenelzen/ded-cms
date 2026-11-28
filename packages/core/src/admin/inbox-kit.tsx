"use client";

import type { ReactNode } from "react";
import { Mail } from "lucide-react";
import type { CollectionField } from "../shared/fields";
import type { InboxDetailProps } from "../shared/config";

/**
 * Building blocks for custom inbox detail views (`inbox.detail` on a code collection).
 * Import from "@bramdenelzen/ded-cms/inbox" in a "use client" file. They render inside the
 * admin, so they pick up its styles and theme.
 */

export type { InboxDetailProps };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Turns a stored value into display text. Media and links show their URL. */
export function inboxText(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (typeof v === "object" && "url" in (v as object)) return String((v as { url: unknown }).url ?? "");
  return JSON.stringify(v);
}

/** A row of buttons, e.g. a `ReplyButton`. */
export function InboxActions({ children }: { children: ReactNode }) {
  return <div className="row inbox-actions">{children}</div>;
}

/** A labelled value. Use it inside `InboxFields` (pass no `fields` to list only your own). */
export function InboxField({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="inbox-field">
      <dt>{label}</dt>
      <dd>{children ?? <span className="muted">–</span>}</dd>
    </div>
  );
}

/**
 * Lists fields as label and plain text, like the default view. Pass the `fields` to show
 * (all, a subset or a different order) and `children` to add your own `InboxField`s after them.
 */
export function InboxFields({
  entry,
  fields,
  children,
}: {
  entry: InboxDetailProps["entry"];
  fields?: CollectionField[];
  children?: ReactNode;
}) {
  return (
    <dl className="inbox-fields">
      {(fields ?? []).map((f) => {
        const value = inboxText(entry.data[f.key]);
        return (
          <InboxField key={f.key} label={f.label}>
            {!value ? null : EMAIL_RE.test(value.trim()) ? <a href={`mailto:${value.trim()}`}>{value}</a> : value}
          </InboxField>
        );
      })}
      {children}
    </dl>
  );
}

/** Opens the marketer's mail app to answer `email`. Renders nothing if it isn't a valid address. */
export function ReplyButton({ email, subject, children = "Reply" }: { email: unknown; subject?: string; children?: ReactNode }) {
  const to = inboxText(email).trim();
  if (!EMAIL_RE.test(to)) return null;
  const query = subject ? `?subject=${encodeURIComponent(subject)}` : "";
  return (
    <a className="btn btn-primary" href={`mailto:${to}${query}`}>
      <Mail /> {children}
    </a>
  );
}
