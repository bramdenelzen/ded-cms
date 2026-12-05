"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Database, Globe, Plus, Search, Settings2 } from "lucide-react";
import { api, type Collection, type EntryRecord } from "../api";
import { entryPath } from "../../shared/fields";
import { Button, Dialog, Empty, FormField, Link, Loading, PageHeader, StatusBadge, formatDate, href, useAdmin, useLoad } from "../ui";
import { EntryForm } from "./entry";

export function CollectionsList() {
  const { collections, user } = useAdmin();
  const [creating, setCreating] = useState<null | "collection" | "global">(null);
  const canEdit = user.role !== "viewer";
  const router = useRouter();
  return (
    <div className="page">
      <PageHeader
        title="Collections"
        actions={
          canEdit && (
            <>
              <Button onClick={() => setCreating("global")}>
                <Globe /> New global
              </Button>
              <Button variant="primary" onClick={() => setCreating("collection")}>
                <Plus /> New collection
              </Button>
            </>
          )
        }
      />
      <p className="muted">
        Collections hold repeating content, such as blog posts or team members. Globals hold one set of values, such as
        the footer or site settings. You decide which fields they have.
      </p>
      <div className="card">
        {collections.length === 0 ? (
          <Empty icon={<Database />} title="No collections yet">
            <p>Create one for your blog, team members, FAQs or anything else you repeat.</p>
          </Empty>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Type</th>
                <th>Fields</th>
                <th>Entries</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {collections.map((c) => (
                <tr key={c.slug} className="clickable" onClick={() => router.push(href(`collections/${c.slug}`))}>
                  <td>
                    <Link to={`collections/${c.slug}`} className="row-link" onClick={(e) => e.stopPropagation()}>
                      {c.name}
                    </Link>
                    <div className="xs muted">{c.slug}</div>
                  </td>
                  <td>
                    <span className="badge plain">{c.kind === "global" ? "Global" : "Collection"}</span>
                  </td>
                  <td className="muted">{c.fields.filter((f) => !f.archived).length}</td>
                  <td className="muted">{c.kind === "global" ? "—" : c.entryCount}</td>
                  <td style={{ textAlign: "right" }}>
                    <Link to={`collections/${c.slug}/schema`} className="btn btn-sm" onClick={(e) => e.stopPropagation()}>
                      <Settings2 /> Fields
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {creating && <NewCollectionDialog kind={creating} onClose={() => setCreating(null)} />}
    </div>
  );
}

function NewCollectionDialog({ kind, onClose }: { kind: "collection" | "global"; onClose: () => void }) {
  const { refreshCollections } = useAdmin();
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toSlug = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .replace(/^[^a-z]+/, "");
  const submit = async () => {
    try {
      const c = await api.post<Collection>("collections", { name, slug, kind });
      await refreshCollections();
      router.push(href(`collections/${c.slug}/schema`));
    } catch (e: any) {
      setError(e.message);
    }
  };
  return (
    <Dialog
      title={kind === "global" ? "New global" : "New collection"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={!name.trim() || !slug}>
            Create
          </Button>
        </>
      }
    >
      <FormField label="Name" required htmlFor="nc-name" help={kind === "global" ? "For example: Footer, Site settings" : "For example: Blog posts, Team members"}>
        <input
          id="nc-name"
          className="input"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (!touched) setSlug(toSlug(e.target.value));
          }}
        />
      </FormField>
      <FormField label="ID" htmlFor="nc-slug" help="Used by developers and in URLs. Can't be changed later.">
        <input
          id="nc-slug"
          className="input"
          value={slug}
          onChange={(e) => {
            setTouched(true);
            setSlug(toSlug(e.target.value));
          }}
        />
      </FormField>
      <p className="small muted">It starts with a Title field. You can add more fields next.</p>
      {error && <div className="notice error">{error}</div>}
    </Dialog>
  );
}

/** Entries of a collection, or the single form of a global. */
export function CollectionView({ slug }: { slug: string }) {
  const { collections } = useAdmin();
  const c = collections.find((x) => x.slug === slug);
  if (!collections.length) return <Loading />;
  if (!c) return <div className="page"><div className="notice error">Collection “{slug}” not found.</div></div>;
  return c.kind === "global" ? <GlobalView collection={c} /> : <EntriesList collection={c} />;
}

function EntriesList({ collection: c }: { collection: Collection }) {
  const { user } = useAdmin();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 200);
    return () => clearTimeout(t);
  }, [q]);
  const entriesPath = `collections/${c.slug}/entries?q=${encodeURIComponent(debounced)}&limit=100`;
  const { data, error, loading } = useLoad(entriesPath, () => api.get<{ entries: EntryRecord[]; total: number }>(entriesPath));
  const canEdit = user.role !== "viewer";
  const visible = c.fields.filter((f) => !f.archived && f.key !== c.titleField && ["text", "select", "date", "number"].includes(f.type)).slice(0, 2);
  const title = (e: EntryRecord) => String((c.titleField && e.data[c.titleField]) || e.slug || "Untitled");
  return (
    <div className="page">
      <PageHeader
        crumbs={<Link to="collections">Collections</Link>}
        title={c.name}
        actions={
          <>
            <Link to={`collections/${c.slug}/schema`} className="btn">
              <Settings2 /> Fields and settings
            </Link>
            {canEdit && (
              <Link to={`collections/${c.slug}/new`} className="btn btn-primary">
                <Plus /> New entry
              </Link>
            )}
          </>
        }
      />
      <div className="row" style={{ position: "relative", maxWidth: 360 }}>
        <Search size={14} style={{ position: "absolute", left: 10, color: "var(--cms-color-text-muted)" }} />
        <input className="input" style={{ paddingLeft: 30 }} placeholder={`Search ${c.name.toLowerCase()}`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search entries" />
      </div>
      {error && <div className="notice error">{error}</div>}
      <div className="card">
        {loading && !data ? (
          <Loading />
        ) : !data?.entries.length ? (
          <Empty icon={<Database />} title={debounced ? "No matches" : "No entries yet"}>
            {canEdit && !debounced && (
              <Link to={`collections/${c.slug}/new`} className="btn btn-primary">
                <Plus /> New entry
              </Link>
            )}
          </Empty>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>{c.fields.find((f) => f.key === c.titleField)?.label ?? "Title"}</th>
                {visible.map((f) => (
                  <th key={f.key}>{f.label}</th>
                ))}
                <th>Status</th>
                <th>Last edited</th>
              </tr>
            </thead>
            <tbody>
              {data.entries.map((e) => (
                <tr key={e.id} className="clickable" onClick={() => router.push(href(`collections/${c.slug}/${e.id}`))}>
                  <td>
                    <Link to={`collections/${c.slug}/${e.id}`} className="row-link" onClick={(ev) => ev.stopPropagation()}>
                      {title(e)}
                    </Link>
                    {e.slug && <div className="xs muted">{c.basePath ? entryPath(c.basePath, e.slug) : e.slug}</div>}
                  </td>
                  {visible.map((f) => (
                    <td key={f.key} className="muted">
                      {String(e.data[f.key] ?? "")}
                    </td>
                  ))}
                  <td>
                    <StatusBadge status={e.status} />
                  </td>
                  <td className="muted small">{formatDate(e.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {data && data.total > data.entries.length && (
        <p className="small muted">
          Showing {data.entries.length} of {data.total}. Search to narrow down.
        </p>
      )}
    </div>
  );
}

function GlobalView({ collection: c }: { collection: Collection }) {
  const { data, error } = useLoad(`collections/${c.slug}/global`, () => api.get<{ entry: EntryRecord }>(`collections/${c.slug}/global`));
  return (
    <div className="page">
      <PageHeader
        crumbs={<Link to="collections">Collections</Link>}
        title={c.name}
        actions={
          <Link to={`collections/${c.slug}/schema`} className="btn">
            <Settings2 /> Fields
          </Link>
        }
      />
      {error && <div className="notice error">{error}</div>}
      {data ? <EntryForm collection={c} entry={data.entry} /> : <Loading />}
    </div>
  );
}
