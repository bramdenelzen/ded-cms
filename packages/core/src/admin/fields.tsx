"use client";

import { useEffect, useId, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Copy, CornerDownRight, Image as ImageIcon, Link2, Plus, Trash2, Upload, X } from "lucide-react";
import { newId } from "../shared/tree";
import {
  BIND_COMPATIBLE,
  defaultProps,
  ENTRY_SLUG,
  ENTRY_URL,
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
  type MenuItem,
  MENU_DEFAULT_DEPTH,
} from "../shared/fields";
import { api, type EntryRecord, type MediaRecord } from "./api";
import { MarkdownEditor } from "./markdown-editor";
import { Button, Dialog, FormField, Switch, useAdmin } from "./ui";

export interface BindOptions {
  /** Fields of the collection whose template is being edited. */
  fields: CollectionField[];
  /** Only offer {field} tokens, not whole-field binding (e.g. SEO texts). */
  tokensOnly?: boolean;
}

const TOKEN_TYPES = new Set(["text", "textarea", "richText"]);

/** The entry fields a component field of this type can be bound to, as select options. */
function bindOptions(type: Field["type"], fields: CollectionField[]): { value: string; label: string }[] {
  const ok = BIND_COMPATIBLE[type];
  if (!ok) return [];
  const opts = fields.filter((f) => !f.archived && ok.includes(f.type)).map((f) => ({ value: f.key, label: f.label }));
  return TOKEN_TYPES.has(type) ? [{ value: ENTRY_SLUG, label: "Slug" }, ...opts] : opts;
}

/** Fields offered as {tokens} inside text: everything with a text form. */
function tokenOptions(fields: CollectionField[]) {
  return [
    { value: ENTRY_SLUG, label: "Slug" },
    { value: ENTRY_URL, label: "Entry page URL" },
    ...fields.filter((f) => !f.archived && ["text", "textarea", "richText", "select", "date", "number"].includes(f.type)).map((f) => ({ value: f.key, label: f.label })),
  ];
}

/** A select of entry fields; keeps showing a stored choice that no longer fits, marked as such. */
function BindSelect({ id, value, options, onChange, label }: { id?: string; value: string; options: { value: string; label: string }[]; onChange: (key: string) => void; label?: string }) {
  const known = options.some((o) => o.value === value);
  return (
    <select id={id} className="select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {!known && <option value={value}>{value} (field missing or wrong type)</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** "Insert field" dropdown that appends a {field} token to a text value. */
function InsertToken({ fields, value, onChange }: { fields: CollectionField[]; value: string; onChange: (v: string) => void }) {
  return (
    <select
      className="select select-sm"
      aria-label="Insert entry field"
      value=""
      onChange={(e) => {
        if (!e.target.value) return;
        onChange(`${value}${value && !value.endsWith(" ") ? " " : ""}{${e.target.value}}`);
      }}
    >
      <option value="">Insert entry field…</option>
      {tokenOptions(fields).map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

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
  const bound = isBind(value);
  const options = bind ? bindOptions(field.type, bind.fields) : [];
  const canBind = !!bind && !bind.tokensOnly && options.length > 0;
  const aside =
    bound || canBind ? (
      <Button
        size="sm"
        variant="ghost"
        onClick={() => onChange(bound ? defaultProps({ [name]: field })[name] : { $bind: options.find((o) => o.value !== ENTRY_SLUG)?.value ?? options[0].value })}
        title="Fill this from the entry that is being shown"
      >
        <Link2 /> {bound ? "Unlink" : "Use entry field"}
      </Button>
    ) : null;
  const tokens = !!bind && !bound && TOKEN_TYPES.has(field.type);

  return (
    <FormField
      label={label}
      required={field.required}
      help={tokens ? [field.description, "Type {field} or use Insert to fill in the entry's value, e.g. “Latest: {title}”."].filter(Boolean).join(" ") : field.description}
      error={error}
      htmlFor={id}
      aside={aside}
    >
      {bound ? (
        <BindSelect id={id} value={(value as any).$bind} options={options} onChange={(k) => onChange({ $bind: k })} />
      ) : (
        <>
          <Control id={id} name={name} field={field} value={value} onChange={onChange} bind={bind} />
          {tokens && <InsertToken fields={bind!.fields} value={(value as string) ?? ""} onChange={onChange} />}
        </>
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
        <MarkdownEditor id={id} value={(value as string) ?? ""} onChange={onChange} />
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
      return <LinkInput id={id} value={value as LinkValue | null} onChange={onChange} bind={bind} />;
    case "list":
      return <ListInput field={field} value={(value as Record<string, unknown>[]) ?? []} onChange={onChange} bind={bind} />;
    case "menu":
      return <MenuInput value={Array.isArray(value) ? (value as MenuItem[]) : []} depth={field.depth ?? MENU_DEFAULT_DEPTH} onChange={onChange} />;
    case "collectionQuery":
      return <CollectionQueryInput id={id} locked={field.collection} map={field.map} value={value as CollectionQueryValue | null} onChange={onChange} />;
    case "entry":
      return <EntryInput id={id} locked={field.collection} map={field.map} value={value as EntryRefValue | null} onChange={onChange} />;
  }
}

/* ---------- Link ---------- */

type LinkPart = string | { $bind: string };

/** Label + URL + new tab. On templates, label and URL can each come from an entry field, or use {tokens}. */
function LinkInput({ id, value, onChange, bind }: { id: string; value: LinkValue | null; onChange: (v: LinkValue | null) => void; bind?: BindOptions }) {
  const v = (value ?? { href: "", label: "" }) as unknown as { label: LinkPart; href: LinkPart; newTab?: boolean };
  const set = (patch: Partial<typeof v>) => onChange({ ...v, ...patch } as unknown as LinkValue);
  const textOpts = bind ? bindOptions("text", bind.fields) : [];
  const hrefOpts = bind ? [{ value: ENTRY_URL, label: "Entry page URL" }, ...bind.fields.filter((f) => !f.archived && f.type === "text").map((f) => ({ value: f.key, label: f.label }))] : [];
  const part = (key: "label" | "href", placeholder: string, opts: { value: string; label: string }[]) => {
    const p = v[key];
    const bound = isBind(p);
    return (
      <div className="stack" style={{ gap: 4 }}>
        <div className="row" style={{ gap: 6 }}>
          {bound ? (
            <BindSelect label={key === "label" ? "Label from entry field" : "URL from entry field"} value={p.$bind} options={opts} onChange={(k) => set({ [key]: { $bind: k } })} />
          ) : (
            <input
              id={key === "label" ? id : undefined}
              className="input"
              placeholder={placeholder}
              aria-label={key === "label" ? "Label" : "URL"}
              value={(p as string) ?? ""}
              onChange={(e) => set({ [key]: e.target.value })}
            />
          )}
          {bind && !bind.tokensOnly && (
            <Button
              size="sm"
              variant="ghost"
              icon
              aria-label={bound ? "Unlink" : "Use entry field"}
              title={bound ? "Type it instead" : "Fill this from the entry that is being shown"}
              onClick={() => set({ [key]: bound ? "" : { $bind: opts[0]?.value ?? ENTRY_SLUG } })}
            >
              {bound ? <X /> : <Link2 />}
            </Button>
          )}
        </div>
        {bind && !bound && <InsertToken fields={bind.fields} value={(p as string) ?? ""} onChange={(t) => set({ [key]: t })} />}
      </div>
    );
  };
  return (
    <div className="fieldset">
      {part("label", "Label", textOpts)}
      {part("href", "/page or https://…", hrefOpts)}
      <label className="row small">
        <Switch checked={!!v.newTab} onChange={(b) => set({ newTab: b })} label="Open in new tab" />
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

/* ---------- Menu ---------- */

const newMenuItem = (): MenuItem => ({ id: newId(), label: "", href: "", children: [] });

/** Height of a menu tree: 1 for an item without children. */
const menuHeight = (item: MenuItem): number => 1 + Math.max(0, ...item.children.map(menuHeight));

/**
 * A nested navigation menu, edited as a tree. Items can be moved up and down, nested under the
 * item above (indent) or moved out a level (outdent), up to `depth` levels.
 */
function MenuInput({ value, depth, onChange }: { value: MenuItem[]; depth: number; onChange: (v: MenuItem[]) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <MenuLevel items={value} level={1} depth={depth} onChange={onChange} open={open} setOpen={setOpen} />
      <div>
        <Button
          size="sm"
          onClick={() => {
            const item = newMenuItem();
            onChange([...value, item]);
            setOpen(item.id);
          }}
        >
          <Plus /> Add menu item
        </Button>
      </div>
      <span className="field-help">
        Up to {depth} levels. Use <CornerDownRight size={12} style={{ verticalAlign: "-2px" }} /> to put an item in the dropdown of the item above it. Leave the URL
        empty for an item that only opens its dropdown.
      </span>
    </div>
  );
}

function MenuLevel({
  items,
  level,
  depth,
  onChange,
  open,
  setOpen,
  onOutdent,
}: {
  items: MenuItem[];
  level: number;
  depth: number;
  onChange: (v: MenuItem[]) => void;
  open: string | null;
  setOpen: (id: string | null) => void;
  /** Move item i of this level out to the parent level, right after its parent. */
  onOutdent?: (i: number) => void;
}) {
  const set = (i: number, item: MenuItem) => onChange(items.map((x, j) => (j === i ? item : x)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...items];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    onChange(next);
  };
  // Indent: the item (and its own sub-items) joins the end of the previous item's dropdown.
  const canIndent = (i: number) => i > 0 && level + menuHeight(items[i]) <= depth;
  const indent = (i: number) => {
    const prev = items[i - 1];
    const next = items.filter((_, j) => j !== i);
    next[i - 1] = { ...prev, children: [...prev.children, items[i]] };
    onChange(next);
  };
  return (
    <ul className="menu-tree" style={{ paddingLeft: level === 1 ? 0 : 8 }}>
      {items.map((item, i) => (
        <li key={item.id}>
          <div className="list-item">
            <div className="list-item-head">
              <span className="name" title={item.label} onClick={() => setOpen(open === item.id ? null : item.id)}>
                {open === item.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {item.label || "Untitled item"}
              </span>
              <Button size="sm" variant="ghost" icon aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                <ChevronUp />
              </Button>
              <Button size="sm" variant="ghost" icon aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)}>
                <ChevronDown />
              </Button>
              <Button size="sm" variant="ghost" icon aria-label="Move out of dropdown" title="Move out of this dropdown" disabled={!onOutdent} onClick={() => onOutdent?.(i)}>
                <ChevronLeft />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon
                aria-label="Put in the dropdown of the item above"
                title={canIndent(i) ? "Put in the dropdown of the item above" : `Menus can be ${depth} levels deep`}
                disabled={!canIndent(i)}
                onClick={() => indent(i)}
              >
                <CornerDownRight />
              </Button>
              <Button size="sm" variant="ghost" icon aria-label="Remove" onClick={() => onChange(items.filter((_, j) => j !== i))}>
                <Trash2 />
              </Button>
            </div>
            {open === item.id && (
              <div className="list-item-body">
                <input className="input" aria-label="Label" placeholder="Label" value={item.label} onChange={(e) => set(i, { ...item, label: e.target.value })} />
                <input
                  className="input"
                  aria-label="URL"
                  placeholder="/page or https://… (empty: only opens the dropdown)"
                  value={item.href}
                  onChange={(e) => set(i, { ...item, href: e.target.value })}
                />
                <label className="row small">
                  <Switch checked={!!item.newTab} onChange={(b) => set(i, { ...item, newTab: b })} label="Open in new tab" />
                  Open in a new tab
                </label>
                {level < depth && (
                  <div>
                    <Button
                      size="sm"
                      onClick={() => {
                        const child = newMenuItem();
                        set(i, { ...item, children: [...item.children, child] });
                        setOpen(child.id);
                      }}
                    >
                      <Plus /> Add to dropdown
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
          {item.children.length > 0 && (
            <MenuLevel
              items={item.children}
              level={level + 1}
              depth={depth}
              open={open}
              setOpen={setOpen}
              onChange={(children) => set(i, { ...item, children })}
              onOutdent={(ci) => {
                const moved = item.children[ci];
                const next = [...items];
                next[i] = { ...item, children: item.children.filter((_, j) => j !== ci) };
                next.splice(i + 1, 0, moved);
                onChange(next);
              }}
            />
          )}
        </li>
      ))}
    </ul>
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
        {value && (
          <input
            className="input"
            aria-label="Alt text"
            // Empty means: use the media library's alt text, so editing it there updates this image too.
            placeholder={!value.customAlt && value.alt ? value.alt : "Alt text from the media library"}
            title="Leave empty to use the alt text from the media library"
            value={value.customAlt ? value.alt : ""}
            onChange={(e) => {
              const { customAlt: _, ...rest } = value;
              onChange(e.target.value ? { ...rest, alt: e.target.value, customAlt: true } : { ...rest, alt: "" });
            }}
          />
        )}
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

/**
 * Upload a new file, or replace the file of an existing media item (`replaceId`). The server first
 * says where the file goes: posted to the CMS (local disk), or put straight into Vercel Blob storage
 * with a one-file token, because serverless functions refuse large request bodies.
 */
export async function uploadFile(file: File, replaceId?: string): Promise<MediaRecord> {
  let dims: { w: number; h: number } | null = null;
  if (file.type.startsWith("image/")) {
    dims = await new Promise<{ w: number; h: number } | null>((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => resolve(null);
      img.src = URL.createObjectURL(file);
    });
  }
  const target = replaceId ? `media/${replaceId}/file` : "media";
  const plan = await api.post<{ mode: "form" } | { mode: "direct"; pathname: string; token: string }>("media/uploads", {
    filename: file.name,
    mime: file.type,
    size: file.size,
    replaceId,
  });
  if (plan.mode === "direct") {
    const { put } = await import("@vercel/blob/client");
    await put(plan.pathname, file, {
      access: "public",
      token: plan.token,
      contentType: file.type,
      multipart: file.size > 5 * 1024 * 1024,
    });
    return api.post<MediaRecord>(target, { pathname: plan.pathname, width: dims?.w, height: dims?.h });
  }
  const form = new FormData();
  form.set("file", file);
  if (dims) {
    form.set("width", String(dims.w));
    form.set("height", String(dims.h));
  }
  return api.post<MediaRecord>(target, form);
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
