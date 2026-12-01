"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Inbox as InboxIcon, MailOpen, Search, Trash2 } from "lucide-react";
import { api, type InboxEntry } from "../api";
import type { CollectionField } from "../../shared/fields";
import { Button, Empty, Loading, PageHeader, formatDate, useAdmin, useLoad } from "../ui";
import type { InboxOptions } from "../../shared/config";
import { InboxFields, inboxText as text } from "../inbox-kit";

/** Read-only inbox for a code collection with `admin: "inbox"`, e.g. contact form messages. */
export function InboxView({ slug }: { slug: string }) {
  const { inboxes, refreshInboxes, user, toast, confirm, meta } = useAdmin();
  const options: InboxOptions = meta.inboxes?.[slug] ?? {};
  const inbox = inboxes.find((i) => i.slug === slug);
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 200);
    return () => clearTimeout(t);
  }, [q]);
  const listPath = `inbox/${slug}?q=${encodeURIComponent(debounced)}&limit=200`;
  const { data, error, loading, setData } = useLoad(listPath, () => api.get<{ entries: InboxEntry[]; total: number }>(listPath));

  const fields = useMemo(() => (inbox?.fields ?? []).filter((f) => !f.archived), [inbox]);
  // The list shows a title and a one-line preview. The developer picks them with `inbox.title`
  // and `inbox.preview`; otherwise the first field and the first long text.
  const titleField = fields.find((f) => f.key === options.title) ?? fields[0];
  const previewField =
    fields.find((f) => f.key === options.preview) ?? fields.find((f) => f.key !== titleField?.key && (f.type === "textarea" || f.type === "richText"));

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
    const ok = await confirm({ title: "Delete this message?", message: "This cannot be undone.", confirmLabel: "Delete message", danger: true });
    if (!ok) return;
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

  const who = (e: InboxEntry) => text(titleField && e.data[titleField.key]) || "Message";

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
        <Search size={14} style={{ position: "absolute", left: 10, color: "var(--cms-color-text-muted)" }} />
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
          <div className="inbox" data-open={open ? "" : undefined}>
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
                  collection={{ slug, name: inbox.name }}
                  custom={options.detail}
                  canDelete={canDelete}
                  onUnread={() => markUnread(open)}
                  onDelete={() => remove(open)}
                  onBack={() => setOpenId(null)}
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
  collection,
  custom: Custom,
  canDelete,
  onUnread,
  onDelete,
  onBack,
}: {
  entry: InboxEntry;
  fields: CollectionField[];
  title: string;
  collection: { slug: string; name: string };
  custom?: InboxOptions["detail"];
  canDelete: boolean;
  onUnread: () => void;
  onDelete: () => void;
  onBack: () => void;
}) {
  return (
    <article>
      {/* Narrow screens show the list or one message; this goes back to the list. */}
      <Button variant="ghost" size="sm" className="inbox-back" onClick={onBack}>
        <ArrowLeft /> All messages
      </Button>
      <div className="row wrap" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <div className="small muted">Received {formatDate(entry.createdAt)}</div>
        </div>
        <div className="row">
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
      <div className="inbox-body">
        {Custom ? <Custom entry={entry} fields={fields} collection={collection} /> : <InboxFields entry={entry} fields={fields} />}
      </div>
    </article>
  );
}
