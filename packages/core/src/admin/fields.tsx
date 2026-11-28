"use client";

import { useEffect, useId, useState } from "react";
import { ChevronDown, ChevronRight, ChevronUp, Copy, Image as ImageIcon, Link2, Plus, Trash2, Upload, X } from "lucide-react";
import {
  defaultProps,
  entryMapFieldKey,
  ENTRY_MAP_COMPATIBLE,
  fieldLabel,
  titleCase,
  type CollectionField,
  type CollectionQueryValue,
  type EntryMap,
  type EntryMapValueChoice,
  type EntryRefValue,
  type Field,
  type FieldMap,
  type ImageValue,
  type LinkValue,
} from "../shared/fields";
import { api, type EntryRecord, type MediaRecord } from "./api";
import { Button, Dialog, FormField, Switch, useAdmin } from "./ui";

export interface BindOptions {
  /** Fields of the collection whose template is being edited. */
  fields: CollectionField[];
}

const BINDABLE = new Set(["text", "textarea", "richText", "image", "date", "number", "link"]);

function isBind(v: unknown): v is { $bind: string } {
  return !!v && typeof v === "object" && "$bind" in (v as object);
}

/** One labelled input for any field type. */
export function FieldInput({
  name,
  field,
  value,
  onChange,
  bind,
  error,
}: {
  name: string;
  field: Field;
  value: unknown;
  onChange: (v: unknown) => void;
  bind?: BindOptions;
  error?: string | null;
}) {
  const id = useId();
  const label = fieldLabel(name, field);
  const canBind = bind && BINDABLE.has(field.type);
  const bound = isBind(value);
  const aside = canBind ? (
    <Button
      size="sm"
      variant="ghost"
      onClick={() => onChange(bound ? defaultProps({ [name]: field })[name] : { $bind: bind!.fields[0]?.key ?? "title" })}
      title="Fill this from the entry that is being shown"
    >
      <Link2 /> {bound ? "Unlink" : "Use entry field"}
    </Button>
  ) : null;

  return (
    <FormField label={label} required={field.required} help={field.description} error={error} htmlFor={id} aside={aside}>
      {bound ? (
        <select id={id} className="select" value={(value as any).$bind} onChange={(e) => onChange({ $bind: e.target.value })}>
          <option value="slug">Slug</option>
          {bind!.fields
            .filter((f) => !f.archived)
            .map((f) => (
              <option key={f.key} value={f.key}>
                {f.label}
              </option>
            ))}
        </select>
      ) : (
        <Control id={id} name={name} field={field} value={value} onChange={onChange} bind={bind} />
      )}
    </FormField>
  );
}

function Control({
  id,
  name,
  field,
  value,
  onChange,
  bind,
}: {
  id: string;
  name: string;
  field: Field;
  value: unknown;
  onChange: (v: unknown) => void;
  bind?: BindOptions;
}) {
  switch (field.type) {
    case "text":
      return (
        <input id={id} className="input" value={(value as string) ?? ""} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} />
      );
    case "textarea":
      return (
        <textarea id={id} className="textarea" value={(value as string) ?? ""} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} />
      );
    case "richText":
      return (
        <>
          <textarea id={id} className="textarea mono" rows={8} value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} />
          <span className="field-help">Markdown: **bold**, *italic*, [link](https://…), # Heading, - list</span>
        </>
      );
    case "number":
      return (
        <input
          id={id}
          type="number"
          className="input"
          min={field.min}
          max={field.max}
          value={value == null || Number.isNaN(value) ? "" : String(value)}
          onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
        />
      );
    case "boolean":
      return <Switch checked={!!value} onChange={onChange} label={fieldLabel(name, field)} />;
    case "date":
      return <input id={id} type="date" className="input" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} />;
    case "select":
      return (
        <select id={id} className="select" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)}>
          {!field.required && <option value="">—</option>}
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    case "image":
      return <ImageInput value={value as ImageValue | null} onChange={onChange} />;
    case "link":
      return <LinkInput id={id} value={value as LinkValue | null} onChange={onChange} />;
    case "list":
      return <ListInput field={field} value={(value as Record<string, unknown>[]) ?? []} onChange={onChange} bind={bind} />;
    case "collectionQuery":
      return <CollectionQueryInput id={id} locked={field.collection} map={field.map} value={value as CollectionQueryValue | null} onChange={onChange} />;
    case "entry":
      return <EntryInput id={id} locked={field.collection} map={field.map} value={value as EntryRefValue | null} onChange={onChange} />;
  }
}

/* ---------- Link ---------- */

function LinkInput({ id, value, onChange }: { id: string; value: LinkValue | null; onChange: (v: LinkValue | null) => void }) {
  const v = value ?? { href: "", label: "" };
  return (
    <div className="fieldset">
      <input id={id} className="input" placeholder="Label" value={v.label} onChange={(e) => onChange({ ...v, label: e.target.value })} />
      <input className="input" placeholder="/page or https://…" value={v.href} onChange={(e) => onChange({ ...v, href: e.target.value })} aria-label="URL" />
      <label className="row small">
        <Switch checked={!!v.newTab} onChange={(b) => onChange({ ...v, newTab: b })} label="Open in new tab" />
        Open in a new tab
      </label>
    </div>
  );
}

/* ---------- List ---------- */

function ListInput({
  field,
  value,
  onChange,
  bind,
}: {
  field: Extract<Field, { type: "list" }>;
  value: Record<string, unknown>[];
  onChange: (v: unknown) => void;
  bind?: BindOptions;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const fields = field.fields as FieldMap;
  const labelKey = field.itemLabel ?? Object.keys(fields).find((k) => fields[k].type === "text");
  const set = (i: number, item: Record<string, unknown>) => onChange(value.map((x, j) => (j === i ? item : x)));
  const move = (i: number, d: number) => {
    const next = [...value];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    onChange(next);
    setOpen(null);
  };
  return (
    <div className="stack" style={{ gap: 6 }}>
      {value.map((item, i) => (
        <div className="list-item" key={i}>
          <div className="list-item-head">
            <span className="name" onClick={() => setOpen(open === i ? null : i)}>
              {open === i ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{" "}
              {(labelKey && typeof item[labelKey] === "string" && (item[labelKey] as string)) || `Item ${i + 1}`}
            </span>
            <Button size="sm" variant="ghost" icon aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
              <ChevronUp />
            </Button>
            <Button size="sm" variant="ghost" icon aria-label="Move down" disabled={i === value.length - 1} onClick={() => move(i, 1)}>
              <ChevronDown />
            </Button>
            <Button size="sm" variant="ghost" icon aria-label="Duplicate" onClick={() => onChange([...value.slice(0, i + 1), structuredClone(item), ...value.slice(i + 1)])}>
              <Copy />
            </Button>
            <Button size="sm" variant="ghost" icon aria-label="Remove" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              <Trash2 />
            </Button>
          </div>
          {open === i && (
            <div className="list-item-body">
              {Object.entries(fields).map(([k, f]) => (
                <FieldInput key={k} name={k} field={f} value={item[k]} onChange={(v) => set(i, { ...item, [k]: v })} bind={bind} />
              ))}
            </div>
          )}
        </div>
      ))}
      <Button
        size="sm"
        onClick={() => {
          onChange([...value, defaultProps(fields)]);
          setOpen(value.length);
        }}
      >
        <Plus /> Add item
      </Button>
    </div>
  );
}

/* ---------- Collection query ---------- */

function CollectionQueryInput({
  id,
  locked,
  map,
  value,
  onChange,
}: {
  id: string;
  locked?: string;
  map?: EntryMap;
  value: CollectionQueryValue | null;
  onChange: (v: CollectionQueryValue | null) => void;
}) {
  const { collections } = useAdmin();
  const list = collections.filter((c) => c.kind === "collection");
  const v: CollectionQueryValue = value ?? { collection: locked ?? "", limit: 3 };
  const col = list.find((c) => c.slug === v.collection);
  const fields = col?.fields.filter((f) => !f.archived) ?? [];
  return (
    <div className="fieldset">
      {!locked && (
        <select id={id} className="select" value={v.collection} onChange={(e) => onChange(e.target.value ? { collection: e.target.value, limit: v.limit ?? 3 } : null)}>
          <option value="">Choose a collection…</option>
          {list.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
      )}
      {col && (
        <>
          <div className="stack" style={{ gap: 6 }}>
            <span className="small muted">Only show entries where</span>
            {(v.filters ?? []).map((flt, i) => (
              <div className="row" key={i}>
                <select className="select" aria-label="Filter field" value={flt.field} onChange={(e) => onChange({ ...v, filters: v.filters!.map((x, j) => (j === i ? { ...x, field: e.target.value } : x)) })}>
                  {fields.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </select>
                <select className="select" aria-label="Operator" style={{ width: 110 }} value={flt.op} onChange={(e) => onChange({ ...v, filters: v.filters!.map((x, j) => (j === i ? { ...x, op: e.target.value as any } : x)) })}>
                  <option value="eq">is</option>
                  <option value="neq">is not</option>
                  <option value="contains">contains</option>
                </select>
                <input className="input" aria-label="Value" value={flt.value} onChange={(e) => onChange({ ...v, filters: v.filters!.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} />
                <Button size="sm" variant="ghost" icon aria-label="Remove filter" onClick={() => onChange({ ...v, filters: v.filters!.filter((_, j) => j !== i) })}>
                  <X />
                </Button>
              </div>
            ))}
            <div>
              <Button size="sm" onClick={() => onChange({ ...v, filters: [...(v.filters ?? []), { field: fields[0]?.key ?? "", op: "eq", value: "" }] })}>
                <Plus /> Add filter
              </Button>
            </div>
          </div>
          <div className="row">
            <select className="select" aria-label="Sort by" value={v.sort?.field ?? ""} onChange={(e) => onChange({ ...v, sort: e.target.value ? { field: e.target.value, dir: v.sort?.dir ?? "desc" } : undefined })}>
              <option value="">Newest first</option>
              <option value="publishedAt">Publish date</option>
              {fields.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
            {v.sort && (
              <select className="select" aria-label="Direction" style={{ width: 120 }} value={v.sort.dir} onChange={(e) => onChange({ ...v, sort: { ...v.sort!, dir: e.target.value as any } })}>
                <option value="desc">Descending</option>
                <option value="asc">Ascending</option>
              </select>
            )}
          </div>
          <label className="row small">
            Show at most
            <input className="input" type="number" min={1} max={100} style={{ width: 80 }} value={v.limit ?? 3} onChange={(e) => onChange({ ...v, limit: Number(e.target.value) || 1 })} />
            entries
          </label>
          {map && <EntryMapInput map={map} fields={col.fields} value={v.map} onChange={(m) => onChange({ ...v, map: m })} />}
        </>
      )}
    </div>
  );
}

/** One dropdown per slot of a component's entry map: which collection field fills it. */
function EntryMapInput({
  map,
  fields,
  value,
  onChange,
}: {
  map: EntryMap;
  fields: CollectionField[];
  value: EntryMapValueChoice | undefined;
  onChange: (v: EntryMapValueChoice) => void;
}) {
  return (
    <div className="stack" style={{ gap: 6 }}>
      <span className="small muted">Show in each item</span>
      {Object.entries(map).map(([slot, def]) => {
        const options = fields.filter((f) => !f.archived && ENTRY_MAP_COMPATIBLE[def.kind].includes(f.type));
        const selected = entryMapFieldKey(def, value?.[slot], fields) ?? "";
        return (
          <label key={slot} className="row small" style={{ justifyContent: "space-between" }}>
            <span>{def.label ?? titleCase(slot)}</span>
            <select className="select" style={{ width: "60%" }} value={selected} onChange={(e) => onChange({ ...value, [slot]: e.target.value })}>
              <option value="">Nothing</option>
              {options.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
        );
      })}
    </div>
  );
}

/* ---------- Single entry ---------- */

function EntryInput({
  id,
  locked,
  map,
  value,
  onChange,
}: {
  id: string;
  locked?: string;
  map?: EntryMap;
  value: EntryRefValue | null;
  onChange: (v: EntryRefValue | null) => void;
}) {
  const { collections } = useAdmin();
  const list = collections.filter((c) => c.kind === "collection");
  const slug = value?.collection ?? locked ?? "";
  const [entries, setEntries] = useState<EntryRecord[]>([]);
  const col = list.find((c) => c.slug === slug);
  useEffect(() => {
    if (!slug) return setEntries([]);
    api
      .get<{ entries: EntryRecord[] }>(`collections/${slug}/entries?limit=100`)
      .then((r) => setEntries(r.entries))
      .catch(() => setEntries([]));
  }, [slug]);
  const title = (e: EntryRecord) => String((col?.titleField && e.data[col.titleField]) || e.slug || e.id.slice(0, 8));
  return (
    <div className="fieldset">
      {!locked && (
        <select id={id} className="select" value={slug} onChange={(e) => onChange(e.target.value ? { collection: e.target.value, id: "" } : null)}>
          <option value="">Choose a collection…</option>
          {list.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
      )}
      {slug && (
        <select className="select" aria-label="Entry" value={value?.id ?? ""} onChange={(e) => onChange({ ...value, collection: slug, id: e.target.value })}>
          <option value="">Choose an entry…</option>
          {entries.map((e) => (
            <option key={e.id} value={e.id}>
              {title(e)}
              {e.status === "draft" ? " (draft)" : ""}
            </option>
          ))}
        </select>
      )}
      {map && col && <EntryMapInput map={map} fields={col.fields} value={value?.map} onChange={(m) => onChange({ collection: slug, id: value?.id ?? "", map: m })} />}
    </div>
  );
}

/* ---------- Image + media library ---------- */

function ImageInput({ value, onChange }: { value: ImageValue | null; onChange: (v: ImageValue | null) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="image-field">
      <div className="preview" style={value?.url ? { backgroundImage: `url("${value.url}")` } : undefined} />
      <div className="stack" style={{ gap: 6, minWidth: 0 }}>
        <div className="row">
          <Button size="sm" onClick={() => setOpen(true)}>
            <ImageIcon /> {value ? "Change" : "Choose image"}
          </Button>
          {value && (
            <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
              Remove
            </Button>
          )}
        </div>
        {value && <input className="input" aria-label="Alt text" placeholder="Alt text (describe the image)" value={value.alt} onChange={(e) => onChange({ ...value, alt: e.target.value })} />}
      </div>
      {open && (
        <MediaPicker
          onClose={() => setOpen(false)}
          onPick={(m) => {
            onChange({ id: m.id, url: m.url, alt: m.alt, width: m.width, height: m.height });
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

export async function uploadFile(file: File): Promise<MediaRecord> {
  const form = new FormData();
  form.set("file", file);
  if (file.type.startsWith("image/")) {
    const dims = await new Promise<{ w: number; h: number } | null>((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => resolve(null);
      img.src = URL.createObjectURL(file);
    });
    if (dims) {
      form.set("width", String(dims.w));
      form.set("height", String(dims.h));
    }
  }
  return api.post<MediaRecord>("media", form);
}

export function UploadZone({ onUploaded }: { onUploaded: (m: MediaRecord) => void }) {
  const { toast } = useAdmin();
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const handle = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    for (const f of Array.from(files)) {
      try {
        onUploaded(await uploadFile(f));
      } catch (e: any) {
        toast(`${f.name}: ${e.message}`, { error: true });
      }
    }
    setBusy(false);
  };
  return (
    <label
      htmlFor={id}
      className={`dropzone${active ? " active" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setActive(true);
      }}
      onDragLeave={() => setActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setActive(false);
        handle(e.dataTransfer.files);
      }}
      style={{ cursor: "pointer", display: "block" }}
    >
      <Upload size={20} />
      <div>{busy ? "Uploading…" : "Drop files here or click to upload"}</div>
      <div className="xs">PNG, JPG, GIF, WebP, AVIF, SVG, PDF or MP4, up to 20 MB</div>
      <input id={id} type="file" multiple className="sr-only" onChange={(e) => handle(e.target.files)} />
    </label>
  );
}

function MediaPicker({ onClose, onPick }: { onClose: () => void; onPick: (m: MediaRecord) => void }) {
  const [items, setItems] = useState<MediaRecord[] | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => {
      api.get<MediaRecord[]>(`media${q ? `?q=${encodeURIComponent(q)}` : ""}`).then(setItems);
    }, 150);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <Dialog title="Choose an image" onClose={onClose} wide>
      <UploadZone onUploaded={(m) => onPick(m)} />
      <input className="input" placeholder="Search media" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search media" />
      <div className="media-grid">
        {items
          ?.filter((m) => m.mime.startsWith("image/"))
          .map((m) => (
            <button key={m.id} className="media-tile" onClick={() => onPick(m)}>
              <div className="img" style={{ backgroundImage: `url("${m.url}")` }} />
              <div className="meta">{m.filename}</div>
            </button>
          ))}
      </div>
      {items && items.length === 0 && <p className="muted small">No images yet. Upload one above.</p>}
    </Dialog>
  );
}
