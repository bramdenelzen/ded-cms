"use client";

import { useEffect, useMemo, useState } from "react";
import { Inbox as InboxIcon, Mail, MailOpen, Search, Trash2 } from "lucide-react";
import { api, type InboxEntry } from "../api";
import { Button, Empty, Loading, PageHeader, formatDate, useAdmin, useLoad } from "../ui";
import type { CollectionField } from "../../shared/fields";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (typeof v === "object" && "url" in (v as object)) return String((v as { url: unknown }).url ?? "");
  return JSON.stringify(v);
}

/** Read-only inbox for a code collection with `admin: "inbox"`, e.g. contact form messages. */
export function InboxView({ slug }: { slug: string }) {
  const { inboxes, refreshInboxes, user, toast } = useAdmin();
  const inbox = inboxes.find((i) => i.slug === slug);
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 200);
    return () => clearTimeout(t);
  }, [q]);
  const { data, error, loading, setData } = useLoad(
    () => api.get<{ entries: InboxEntry[]; total: number }>(`inbox/${slug}?q=${encodeURIComponent(debounced)}&limit=200`),
    [slug, debounced],
  );

  const fields = useMemo(() => (inbox?.fields ?? []).filter((f) => !f.archived), [inbox]);
  // Which fields name the sender and preview the message: the first text field, an email field, a long text.
  const nameField = fields.find((f) => f.type === "text" && !/mail/i.test(f.key)) ?? fields[0];
  const emailField = fields.find((f) => /mail/i.test(f.key));
  const previewField = fields.find((f) => f.type === "textarea" || f.type === "richText");

  const entries = data?.entries ?? [];
  const open = entries.find((e) => e.id === openId) ?? null;
  const canDelete = user.role !== "viewer";

  const update = (id: string, patch: Partial<InboxEntry>) => {
    if (data) setData({ ...data, entries: data.entries.map((e) => (e.id === id ? { ...e, ...patch } : e)) });
  };

  const select = async (e: InboxEntry) => {
    setOpenId(e.id);
    if (!e.readAt) {
      update(e.id, { readAt: new Date().toISOString() });
      await api.post(`inbox/${slug}/${e.id}/read`).catch(() => {});
      refreshInboxes().catch(() => {});
    }
  };
  const markUnread = async (e: InboxEntry) => {
    await api.post(`inbox/${slug}/${e.id}/unread`);
    update(e.id, { readAt: null });
    setOpenId(null);
    refreshInboxes().catch(() => {});
  };
  const remove = async (e: InboxEntry) => {
    if (!window.confirm("Delete this message? This cannot be undone.")) return;
    try {
      await api.del(`inbox/${slug}/${e.id}`);
      if (data) setData({ entries: data.entries.filter((x) => x.id !== e.id), total: data.total - 1 });
      setOpenId(null);
      refreshInboxes().catch(() => {});
      toast("Message deleted");
    } catch (err: any) {
      toast(err?.message ?? "Couldn't delete the message", { error: true });
    }
  };

  if (!inboxes.length && loading) return <Loading />;
  if (!inbox) {
    return (
      <div className="page">
        <div className="notice error">Inbox “{slug}” not found.</div>
      </div>
    );
  }

  const who = (e: InboxEntry) => text(nameField && e.data[nameField.key]) || text(emailField && e.data[emailField.key]) || "Message";
  const email = (e: InboxEntry) => {
    const v = text(emailField && e.data[emailField.key]).trim();
    return EMAIL_RE.test(v) ? v : "";
  };

  return (
    <div className="page">
      <PageHeader
        crumbs="Inbox"
        title={inbox.name}
        actions={
          <span className="small muted">
            {inbox.total} {inbox.total === 1 ? "message" : "messages"}
            {inbox.unread > 0 ? `, ${inbox.unread} unread` : ""}
          </span>
        }
      />
      <div className="row" style={{ position: "relative", maxWidth: 360 }}>
        <Search size={14} style={{ position: "absolute", left: 10, color: "var(--text-muted)" }} />
        <input className="input" style={{ paddingLeft: 30 }} placeholder="Search messages" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search messages" />
      </div>
      {error && <div className="notice error">{error}</div>}
      <div className="card">
        {loading && !data ? (
          <Loading />
        ) : entries.length === 0 ? (
          <Empty icon={<InboxIcon />} title={debounced ? "No matches" : "No messages yet"}>
            {!debounced && <p className="small muted">Messages the website receives show up here.</p>}
          </Empty>
        ) : (
          <div className="inbox">
            <div className="inbox-list" role="list">
              {entries.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  role="listitem"
                  className={`inbox-item ${e.readAt ? "" : "unread"}`}
                  aria-current={e.id === openId ? "true" : undefined}
                  onClick={() => select(e)}
                >
                  <div className="top">
                    <span className="who">{who(e)}</span>
                    <span className="xs muted" style={{ flex: "none" }}>
                      {formatDate(e.createdAt)}
                    </span>
                  </div>
                  {previewField && <div className="preview">{text(e.data[previewField.key]) || " "}</div>}
                </button>
              ))}
            </div>
            <div className="inbox-detail">
              {open ? (
                <Detail
                  entry={open}
                  fields={fields}
                  title={who(open)}
                  email={email(open)}
                  canDelete={canDelete}
                  onUnread={() => markUnread(open)}
                  onDelete={() => remove(open)}
                />
              ) : (
                <Empty icon={<MailOpen />} title="Select a message" />
              )}
            </div>
          </div>
        )}
      </div>
      {data && data.total > entries.length && (
        <p className="small muted">
          Showing the newest {entries.length} of {data.total}. Search to find older ones.
        </p>
      )}
    </div>
  );
}

function Detail({
  entry,
  fields,
  title,
  email,
  canDelete,
  onUnread,
  onDelete,
}: {
  entry: InboxEntry;
  fields: CollectionField[];
  title: string;
  email: string;
  canDelete: boolean;
  onUnread: () => void;
  onDelete: () => void;
}) {
  return (
    <article>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <div className="small muted">Received {formatDate(entry.createdAt)}</div>
        </div>
        <div className="row">
          {email && (
            <a className="btn btn-primary" href={`mailto:${email}`}>
              <Mail /> Reply
            </a>
          )}
          <Button onClick={onUnread}>
            <MailOpen /> Mark unread
          </Button>
          {canDelete && (
            <Button variant="danger" icon onClick={onDelete} aria-label="Delete message" title="Delete message">
              <Trash2 />
            </Button>
          )}
        </div>
      </div>
      <dl>
        {fields.map((f) => {
          const value = text(entry.data[f.key]);
          return (
            <div key={f.key} style={{ display: "contents" }}>
              <dt>{f.label}</dt>
              <dd>
                {!value ? (
                  <span className="muted">–</span>
                ) : EMAIL_RE.test(value.trim()) ? (
                  <a href={`mailto:${value.trim()}`}>{value}</a>
                ) : (
                  value
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </article>
  );
}
