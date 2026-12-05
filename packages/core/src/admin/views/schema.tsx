"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, ChevronDown, ChevronUp, LayoutTemplate, Pencil, Plus, Trash2, X } from "lucide-react";
import { COLLECTION_FIELD_TYPES, type CollectionField, type CollectionFieldType } from "../../shared/fields";
import { api, type Collection, type FieldUsage, type PageRecord } from "../api";
import { Button, Dialog, FormField, Link, Loading, PageHeader, Switch, href, useAdmin } from "../ui";

const TYPE_LABELS: Record<CollectionFieldType, string> = {
  text: "Short text",
  textarea: "Long text",
  richText: "Rich text (Markdown)",
  number: "Number",
  boolean: "Yes / no",
  date: "Date",
  select: "Choice list",
  image: "Image",
  entry: "Link to another entry",
};

export function SchemaEditor({ slug }: { slug: string }) {
  const { collections, refreshCollections, toast, confirm, user } = useAdmin();
  const router = useRouter();
  const c = collections.find((x) => x.slug === slug);
  const [editing, setEditing] = useState<CollectionField | "new" | null>(null);
  const [deleting, setDeleting] = useState<CollectionField | null>(null);
  const readOnly = user.role === "viewer";
  if (!c) return <Loading />;

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      await refreshCollections();
      if (ok) toast(ok);
    } catch (e: any) {
      toast(e.message, { error: true });
    }
  };
  const move = (i: number, d: number) => {
    const keys = c.fields.map((f) => f.key);
    const [k] = keys.splice(i, 1);
    keys.splice(i + d, 0, k);
    run(() => api.put(`collections/${c.slug}/fields`, { keys }));
  };

  return (
    <div className="page">
      <PageHeader
        crumbs={
          <>
            <Link to="collections">Collections</Link> / <Link to={`collections/${c.slug}`}>{c.name}</Link>
          </>
        }
        title="Fields and settings"
        actions={
          !readOnly && (
            <Button variant="primary" onClick={() => setEditing("new")}>
              <Plus /> Add field
            </Button>
          )
        }
      />
      <div className="card">
        <div className="card-header">
          <h2>Fields</h2>
          <span className="xs muted">A field can only be deleted while no entry or page uses it.</span>
        </div>
        {c.fields.map((f, i) => (
          <div className="schema-field" key={f.key} style={f.archived ? { opacity: 0.55 } : undefined}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="row">
                <strong>{f.label}</strong>
                {f.required && <span className="badge plain">Required</span>}
                {f.archived && <span className="badge plain">Archived</span>}
                {c.titleField === f.key && <span className="badge plain">Title</span>}
              </div>
              <div className="row xs muted">
                <span>{TYPE_LABELS[f.type]}</span>·<span className="key">{f.key}</span>
              </div>
            </div>
            {!readOnly && (
              <div className="row" style={{ gap: 2 }}>
                <Button size="sm" variant="ghost" icon aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                  <ChevronUp />
                </Button>
                <Button size="sm" variant="ghost" icon aria-label="Move down" disabled={i === c.fields.length - 1} onClick={() => move(i, 1)}>
                  <ChevronDown />
                </Button>
                <Button size="sm" variant="ghost" icon aria-label="Edit" onClick={() => setEditing(f)}>
                  <Pencil />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  icon
                  aria-label={f.archived ? "Restore" : "Archive"}
                  title={f.archived ? "Restore: show it in forms again" : "Archive: hide it from forms but keep the data"}
                  onClick={() => run(() => api.patch(`collections/${c.slug}/fields/${f.key}`, { archived: !f.archived }), f.archived ? "Field restored" : "Field archived")}
                >
                  {f.archived ? <ArchiveRestore /> : <Archive />}
                </Button>
                <Button size="sm" variant="ghost" icon aria-label="Delete" onClick={() => setDeleting(f)}>
                  <Trash2 />
                </Button>
              </div>
            )}
          </div>
        ))}
        {c.fields.length === 0 && <div className="card-body muted">No fields yet.</div>}
      </div>

      <Settings collection={c} readOnly={readOnly} onRun={run} />

      {!readOnly && (
        <div className="card card-body stack">
          <h2>Delete {c.kind === "global" ? "global" : "collection"}</h2>
          <p className="small muted">Only possible when it has no entries and no page uses it.</p>
          <div>
            <Button
              variant="danger"
              onClick={async () => {
                const ok = await confirm({
                  title: `Delete “${c.name}”?`,
                  message: "This cannot be undone.",
                  confirmLabel: `Delete ${c.kind === "global" ? "global" : "collection"}`,
                  danger: true,
                });
                if (!ok) return;
                try {
                  await api.del(`collections/${c.slug}`);
                  await refreshCollections();
                  router.push(href("collections"));
                } catch (e: any) {
                  toast(e.message, { error: true });
                }
              }}
            >
              <Trash2 /> Delete {c.name}
            </Button>
          </div>
        </div>
      )}

      {editing && (
        <FieldDialog
          collection={c}
          field={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await refreshCollections();
          }}
        />
      )}
      {deleting && (
        <DeleteFieldDialog
          collection={c}
          field={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={async () => {
            setDeleting(null);
            await refreshCollections();
            toast("Field deleted");
          }}
        />
      )}
    </div>
  );
}

function Settings({ collection: c, readOnly, onRun }: { collection: Collection; readOnly: boolean; onRun: (fn: () => Promise<unknown>, ok?: string) => Promise<void> }) {
  const router = useRouter();
  const { toast } = useAdmin();
  const [name, setName] = useState(c.name);
  const [titleField, setTitleField] = useState(c.titleField ?? "");
  const [basePath, setBasePath] = useState(c.basePath ?? "");
  useEffect(() => {
    setName(c.name);
    setTitleField(c.titleField ?? "");
    setBasePath(c.basePath ?? "");
  }, [c]);
  const changed = name !== c.name || titleField !== (c.titleField ?? "") || basePath !== (c.basePath ?? "");
  return (
    <fieldset className="card card-body stack" disabled={readOnly} style={{ margin: 0 }}>
      <h2>Settings</h2>
      <FormField label="Name" htmlFor="cs-name">
        <input id="cs-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </FormField>
      {c.kind === "collection" && (
        <>
          <FormField label="Title field" htmlFor="cs-title" help="Shown in lists and used to generate slugs.">
            <select id="cs-title" className="select" value={titleField} onChange={(e) => setTitleField(e.target.value)}>
              <option value="">None</option>
              {c.fields
                .filter((f) => f.type === "text")
                .map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label}
                  </option>
                ))}
            </select>
          </FormField>
          <FormField label="Own pages" htmlFor="cs-base" help="Give each entry its own URL under this path, for example /blog, or / for top-level URLs such as /studance. A page at the same URL wins over an entry. Leave empty if entries are only shown inside other pages.">
            <input id="cs-base" className="input" placeholder="/blog" value={basePath} onChange={(e) => setBasePath(e.target.value)} />
          </FormField>
        </>
      )}
      <div className="row">
        <Button
          variant="primary"
          disabled={!changed}
          onClick={() => onRun(() => api.patch(`collections/${c.slug}`, { name, titleField: titleField || null, basePath: basePath || null }), "Settings saved")}
        >
          Save settings
        </Button>
        {c.kind === "collection" && c.basePath && (
          <Button
            onClick={async () => {
              try {
                const page = await api.post<PageRecord>(`collections/${c.slug}/template`);
                router.push(href(`pages/${page.id}`));
              } catch (e: any) {
                toast(e.message, { error: true });
              }
            }}
          >
            <LayoutTemplate /> {c.templatePageId ? "Edit page template" : "Design the entry page"}
          </Button>
        )}
      </div>
      {c.kind === "collection" && c.basePath && !c.templatePublished && (
        <p className="xs muted">
          {c.templatePageId
            ? "The template isn't published yet, so entries can't be opened at their URL."
            : "Design and publish the entry page so each entry gets its own URL."}
        </p>
      )}
    </fieldset>
  );
}

function toKey(label: string) {
  const words = label
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  const key = words.map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join("");
  return key.replace(/^[^a-zA-Z]+/, "");
}

function FieldDialog({ collection: c, field, onClose, onSaved }: { collection: Collection; field: CollectionField | null; onClose: () => void; onSaved: () => void }) {
  const { collections } = useAdmin();
  const [f, setF] = useState<CollectionField>(field ?? { key: "", label: "", type: "text", required: false });
  const [keyTouched, setKeyTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isNew = !field;
  const save = async () => {
    try {
      if (isNew) await api.post(`collections/${c.slug}/fields`, f);
      else await api.patch(`collections/${c.slug}/fields/${field!.key}`, f);
      onSaved();
    } catch (e: any) {
      setError(e.message);
    }
  };
  return (
    <Dialog
      title={isNew ? "Add field" : `Edit “${field!.label}”`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={!f.label.trim() || !f.key}>
            {isNew ? "Add field" : "Save"}
          </Button>
        </>
      }
    >
      <FormField label="Label" required htmlFor="fd-label">
        <input
          id="fd-label"
          className="input"
          value={f.label}
          onChange={(e) => setF({ ...f, label: e.target.value, key: isNew && !keyTouched ? toKey(e.target.value) : f.key })}
        />
      </FormField>
      <FormField label="Type" htmlFor="fd-type" help={!isNew ? "The type can only change while the field holds no data." : undefined}>
        <select id="fd-type" className="select" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as CollectionFieldType })}>
          {COLLECTION_FIELD_TYPES.map((t) => (
            <option key={t} value={t}>
              {TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </FormField>
      {f.type === "select" && <OptionsEditor value={f.options ?? []} onChange={(options) => setF({ ...f, options })} />}
      {f.type === "entry" && (
        <FormField label="Links to" htmlFor="fd-col">
          <select id="fd-col" className="select" value={f.collection ?? ""} onChange={(e) => setF({ ...f, collection: e.target.value })}>
            <option value="">Choose a collection…</option>
            {collections
              .filter((x) => x.kind === "collection")
              .map((x) => (
                <option key={x.slug} value={x.slug}>
                  {x.name}
                </option>
              ))}
          </select>
        </FormField>
      )}
      <FormField label="Help text" htmlFor="fd-desc">
        <input id="fd-desc" className="input" value={f.description ?? ""} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </FormField>
      <label className="row small">
        <Switch checked={!!f.required} onChange={(b) => setF({ ...f, required: b })} label="Required" />
        Required to publish
      </label>
      <FormField label="ID" htmlFor="fd-key" help={isNew ? "Used by developers. Can't be changed after the field is created." : "Can't be changed."}>
        <input
          id="fd-key"
          className="input"
          value={f.key}
          disabled={!isNew}
          onChange={(e) => {
            setKeyTouched(true);
            setF({ ...f, key: e.target.value.replace(/[^a-zA-Z0-9_]/g, "") });
          }}
        />
      </FormField>
      {error && <div className="notice error">{error}</div>}
    </Dialog>
  );
}

function OptionsEditor({ value, onChange }: { value: { label: string; value: string }[]; onChange: (v: { label: string; value: string }[]) => void }) {
  return (
    <FormField label="Choices">
      <div className="stack" style={{ gap: 6 }}>
        {value.map((o, i) => (
          <div className="row" key={i}>
            <input
              className="input"
              aria-label="Choice label"
              value={o.label}
              onChange={(e) =>
                onChange(value.map((x, j) => (j === i ? { label: e.target.value, value: toKey(e.target.value) || x.value } : x)))
              }
            />
            <Button size="sm" variant="ghost" icon aria-label="Remove choice" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              <X />
            </Button>
          </div>
        ))}
        <div>
          <Button size="sm" onClick={() => onChange([...value, { label: `Option ${value.length + 1}`, value: `option${value.length + 1}` }])}>
            <Plus /> Add choice
          </Button>
        </div>
      </div>
    </FormField>
  );
}

function DeleteFieldDialog({ collection: c, field, onClose, onDeleted }: { collection: Collection; field: CollectionField; onClose: () => void; onDeleted: () => void }) {
  const [usage, setUsage] = useState<FieldUsage | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.get<FieldUsage>(`collections/${c.slug}/fields/${field.key}/usage`).then(setUsage, (e) => setError(e.message));
  }, [c.slug, field.key]);
  const del = async () => {
    try {
      await api.del(`collections/${c.slug}/fields/${field.key}`);
      onDeleted();
    } catch (e: any) {
      setError(e.message);
    }
  };
  return (
    <Dialog
      title={`Delete “${field.label}”?`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={del} disabled={!usage || usage.inUse}>
            Delete field
          </Button>
        </>
      }
    >
      {!usage && !error && <Loading />}
      {usage && !usage.inUse && <p>No entry or page uses this field, so it can be deleted safely.</p>}
      {usage?.inUse && (
        <>
          <div className="notice error">This field is still in use, so it can't be deleted.</div>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {usage.entries > 0 && (
              <li>
                {usage.entries} {usage.entries === 1 ? "entry has" : "entries have"} a value in it. Clear those values first.
              </li>
            )}
            {usage.isTitleField && <li>It is the title field. Pick another title field in Settings first.</li>}
            {usage.pages.map((p) => (
              <li key={p.id}>
                Used by the page <Link to={`pages/${p.id}`}>{p.title}</Link> (in a filter, sort or entry field link).
              </li>
            ))}
          </ul>
          <p className="small muted">Tip: archive the field instead. It disappears from forms but keeps its data.</p>
        </>
      )}
      {error && <div className="notice error">{error}</div>}
    </Dialog>
  );
}
