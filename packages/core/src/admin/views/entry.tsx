"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Trash2 } from "lucide-react";
import { collectionFieldToField } from "../../shared/fields";
import { api, type Collection, type EntryRecord } from "../api";
import { FieldInput } from "../fields";
import { Button, FormField, Link, Loading, PageHeader, StatusBadge, formatDate, href, useAdmin, useLoad } from "../ui";

export function EntryEdit({ slug, id }: { slug: string; id: string | null }) {
  const { collections } = useAdmin();
  const c = collections.find((x) => x.slug === slug);
  const { data, error } = useLoad(`entries/${id ?? "new"}`, () =>
    id ? api.get<{ entry: EntryRecord }>(`entries/${id}`).then((r) => r.entry) : Promise.resolve(null),
  );
  if (!c) return <Loading />;
  if (error) return <div className="page"><div className="notice error">{error}</div></div>;
  if (id && !data) return <Loading />;
  const title = data ? String((c.titleField && data.data[c.titleField]) || data.slug || "Untitled") : `New ${c.name.toLowerCase().replace(/s$/, "")}`;
  return (
    <div className="page">
      <PageHeader
        crumbs={
          <>
            <Link to="collections">Collections</Link> / <Link to={`collections/${c.slug}`}>{c.name}</Link>
          </>
        }
        title={title}
      />
      <EntryForm key={id ?? "new"} collection={c} entry={data} />
    </div>
  );
}

/** Form for one entry (also used for globals). */
export function EntryForm({ collection: c, entry }: { collection: Collection; entry: EntryRecord | null }) {
  const { user, toast, confirm } = useAdmin();
  const router = useRouter();
  const readOnly = user.role === "viewer";
  const [current, setCurrent] = useState<EntryRecord | null>(entry);
  const [data, setData] = useState<Record<string, unknown>>(entry?.data ?? {});
  const [slug, setSlug] = useState(entry?.slug ?? "");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const fields = c.fields.filter((f) => !f.archived);
  const isGlobal = c.kind === "global";

  const save = async (publish: boolean) => {
    setBusy(true);
    setMissing([]);
    try {
      let saved: EntryRecord;
      if (!current) {
        saved = await api.post<EntryRecord>(`collections/${c.slug}/entries`, { data, slug: slug || undefined, publish });
        toast(publish ? "Published" : "Draft saved");
        router.replace(href(`collections/${c.slug}/${saved.id}`));
      } else {
        saved = await api.patch<EntryRecord>(`entries/${current.id}`, { data, slug: isGlobal ? undefined : slug });
        if (publish) saved = await api.post<EntryRecord>(`entries/${current.id}/publish`);
        toast(publish ? "Published" : "Draft saved");
      }
      setCurrent(saved);
      setSlug(saved.slug ?? "");
      setDirty(false);
    } catch (e: any) {
      if (e.details?.fields) setMissing(e.details.fields);
      toast(e.message, { error: true });
    } finally {
      setBusy(false);
    }
  };

  const unpublish = async () => {
    if (!current) return;
    try {
      setCurrent(await api.post<EntryRecord>(`entries/${current.id}/unpublish`));
      toast("Unpublished");
    } catch (e: any) {
      toast(e.message, { error: true });
    }
  };

  const remove = async () => {
    if (!current) return;
    const ok = await confirm({ title: "Delete this entry?", message: "This cannot be undone.", confirmLabel: "Delete entry", danger: true });
    if (!ok) return;
    try {
      await api.del(`entries/${current.id}`);
      toast("Entry deleted");
      router.push(href(`collections/${c.slug}`));
    } catch (e: any) {
      toast(e.message, { error: true });
    }
  };

  const liveUrl = current?.publishedData && c.basePath && c.templatePublished && current.slug ? `${c.basePath}/${current.slug}` : null;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 260px", gap: 24, alignItems: "start" }}>
      <fieldset className="card card-body stack" disabled={readOnly} style={{ margin: 0 }}>
        {fields.map((f) => (
          <FieldInput
            key={f.key}
            name={f.key}
            field={collectionFieldToField(f)}
            value={data[f.key]}
            error={missing.includes(f.key) ? "This field is required to publish" : null}
            onChange={(v) => {
              setData((d) => ({ ...d, [f.key]: v }));
              setDirty(true);
            }}
          />
        ))}
        {fields.length === 0 && (
          <p className="muted">
            This {isGlobal ? "global" : "collection"} has no fields yet. <Link to={`collections/${c.slug}/schema`}>Add fields</Link>
          </p>
        )}
      </fieldset>
      <aside className="card card-body stack" style={{ position: "sticky", top: 24 }}>
        {current && (
          <div className="row">
            <StatusBadge status={dirty ? "changed" : current.status} />
          </div>
        )}
        {!isGlobal && <PageUrlNotice collection={c} />}
        {!isGlobal && (
          <FormField label="Slug" htmlFor="entry-slug" help={c.basePath ? `URL: ${c.basePath}/${slug || "…"}` : "Leave empty to generate it from the title."}>
            <input
              id="entry-slug"
              className="input"
              value={slug}
              disabled={readOnly}
              onChange={(e) => {
                setSlug(e.target.value);
                setDirty(true);
              }}
            />
          </FormField>
        )}
        {!readOnly && (
          <>
            <Button variant="primary" onClick={() => save(true)} disabled={busy}>
              {current?.status === "published" && !dirty ? "Published" : "Publish"}
            </Button>
            <Button onClick={() => save(false)} disabled={busy || (!!current && !dirty)}>
              Save draft
            </Button>
          </>
        )}
        {liveUrl && (
          <a className="btn btn-ghost" href={liveUrl} target="_blank" rel="noreferrer">
            <ExternalLink /> View live
          </a>
        )}
        {current?.publishedAt && <p className="xs muted">First published {formatDate(current.publishedAt)}</p>}
        {current && !readOnly && (
          <div className="stack" style={{ gap: 8, borderTop: "1px solid var(--cms-color-border)", paddingTop: 16 }}>
            {current.publishedData && (
              <Button size="sm" onClick={unpublish}>
                Unpublish
              </Button>
            )}
            {!isGlobal && (
              <Button size="sm" variant="danger" onClick={remove}>
                <Trash2 /> Delete entry
              </Button>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

/** Explains why an entry of a collection with its own pages is not reachable at its URL yet. */
function PageUrlNotice({ collection: c }: { collection: Collection }) {
  if (!c.basePath || c.templatePublished) return null;
  return (
    <div className="notice small">
      {c.templatePageId ? (
        <>
          Entries go live at <code>{c.basePath}/…</code> once the <Link to={`pages/${c.templatePageId}`}>entry page template</Link> is published.
        </>
      ) : (
        <>
          Entries can't be opened at <code>{c.basePath}/…</code> yet: <Link to={`collections/${c.slug}/schema`}>design the entry page</Link> first.
        </>
      )}
    </div>
  );
}
