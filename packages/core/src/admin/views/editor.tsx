"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CANVAS_TOKENS } from "../../shared/theme";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Laptop,
  Layers as LayersIcon,
  Monitor,
  Redo2,
  Search,
  SlidersHorizontal,
  Smartphone,
  Tablet,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { LAYOUT_OUTLET, type ComponentMeta, type Node, type PageContent, type SeoData } from "../../shared/config";
import { defaultProps, entryPath, type ImageValue } from "../../shared/fields";
import {
  duplicateNode,
  findNode,
  insertNode,
  moveNode,
  newId,
  removeNode,
  updateProps,
  type Location,
} from "../../shared/tree";
import { DRAG_NEW, type FromPreview, type ToPreview } from "../../shared/protocol";
import { api, type Collection, type EntryRecord, type PageRecord } from "../api";
import { FieldInput, type BindOptions } from "../fields";
import { Button, FormField, Loading, StatusBadge, Switch, href, useAdmin, useLoad } from "../ui";

type Device = "desktop" | "laptop" | "tablet" | "mobile";
/**
 * The preview's real viewport width per device. The site inside the iframe always lays out at this
 * width (so its media queries match a real device); when the canvas is narrower, the iframe is
 * scaled down to fit instead of being squeezed.
 */
const WIDTHS: Record<Device, number> = { desktop: 1440, laptop: 1280, tablet: 768, mobile: 390 };
/** The preview frame's border (see .canvas-frame in admin.css), left out of the space to scale into. */
const FRAME_BORDER = 2;
/** At or below this width the canvas is the phone itself: no width switch, no scaling. Matches admin.css. */
const PHONE_EDITOR = "(max-width: 700px)";

/** Below this width the editor shows only the canvas; the side panels open as drawers. Matches admin.css. */
const NARROW_EDITOR = "(max-width: 1099px)";

/** Whether the media query matches, kept up to date. False during server rendering. */
function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(query);
    setMatches(mq.matches);
    const on = () => setMatches(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return matches;
}

export function PageEditor({ id }: { id: string }) {
  const { data: page, error } = useLoad(`pages/${id}`, () => api.get<PageRecord>(`pages/${id}`));
  if (error) return <div className="page"><div className="notice error">{error}</div></div>;
  if (!page) return <Loading />;
  return <Editor initial={page} />;
}

interface History {
  past: PageContent[];
  present: PageContent;
  future: PageContent[];
  /** Typing into the same field merges into one undo step. */
  lastKey: string | null;
  lastAt: number;
}

function Editor({ initial }: { initial: PageRecord }) {
  const { meta, toast, collections, user, refreshCollections } = useAdmin();
  const router = useRouter();
  const readOnly = user.role === "viewer";
  const components = useMemo(() => new Map(meta.components.map((c) => [c.name, c])), [meta.components]);

  const [page, setPage] = useState(initial);
  const [hist, setHist] = useState<History>({ past: [], present: initial.draft, future: [], lastKey: null, lastAt: 0 });
  const content = hist.present;
  const nodes = content.nodes;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [leftTab, setLeftTab] = useState<"add" | "layers">("add");
  const [device, setDevice] = useState<Device>("desktop");
  // Narrow screens: which side panel is open as a drawer over the canvas.
  const narrow = useMedia(NARROW_EDITOR);
  const [drawer, setDrawer] = useState<"left" | "right" | null>(null);
  useEffect(() => {
    if (!narrow) setDrawer(null);
  }, [narrow]);
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector('[aria-modal="true"]')) return;
      // Before the editor's own Escape (deselect): the first Escape only closes the drawer.
      e.stopImmediatePropagation();
      setDrawer(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [drawer]);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [resolved, setResolved] = useState<Record<string, Record<string, unknown>>>({});
  const [ready, setReady] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);

  /* ----- fit the preview's device width into the canvas ----- */
  const canvasEl = useRef<HTMLDivElement>(null);
  const [canvasBox, setCanvasBox] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = canvasEl.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      setCanvasBox({ w: Math.max(0, width - FRAME_BORDER), h: Math.max(400, height) - FRAME_BORDER });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const phone = useMedia(PHONE_EDITOR);
  const deviceWidth = WIDTHS[device];
  const scale = phone || !canvasBox || canvasBox.w <= 0 ? 1 : Math.min(1, canvasBox.w / deviceWidth);

  /* ----- template pages: preview with a sample entry, allow binding to its fields ----- */
  const templateCollection: Collection | undefined = page.templateForSlug
    ? collections.find((c) => c.slug === page.templateForSlug)
    : undefined;
  const [sampleEntries, setSampleEntries] = useState<EntryRecord[]>([]);
  const [sampleId, setSampleId] = useState<string | null>(null);
  useEffect(() => {
    if (!page.templateForSlug) return;
    api.get<{ entries: EntryRecord[] }>(`collections/${page.templateForSlug}/entries?limit=50`).then((r) => {
      setSampleEntries(r.entries);
      setSampleId((s) => s ?? r.entries[0]?.id ?? null);
    });
  }, [page.templateForSlug]);
  const bind: BindOptions | undefined = templateCollection ? { fields: templateCollection.fields } : undefined;

  /* ----- history ----- */
  const commit = useCallback(
    (next: PageContent, key: string | null = null) => {
      if (readOnly) return;
      setHist((h) => {
        const now = Date.now();
        const merge = key !== null && key === h.lastKey && now - h.lastAt < 1200;
        return {
          past: merge ? h.past : [...h.past.slice(-99), h.present],
          present: next,
          future: [],
          lastKey: key,
          lastAt: now,
        };
      });
    },
    [readOnly],
  );
  const undo = useCallback(
    () =>
      setHist((h) =>
        h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future], lastKey: null, lastAt: 0 } : h,
      ),
    [],
  );
  const redo = useCallback(
    () =>
      setHist((h) => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), lastKey: null, lastAt: 0 } : h)),
    [],
  );
  const setNodes = useCallback((n: Node[], key: string | null = null) => commit({ ...content, nodes: n }, key), [commit, content]);

  /* ----- autosave the draft ----- */
  const lastSaved = useRef(JSON.stringify(initial.draft));
  const migratedNotice = useRef(false);
  useEffect(() => {
    if (readOnly || JSON.stringify(content) === lastSaved.current) return;
    setSaving("saving");
    const t = setTimeout(async () => {
      try {
        const saved = await api.patch<PageRecord>(`pages/${page.id}`, { draft: content });
        lastSaved.current = JSON.stringify(content);
        setPage(saved);
        setSaving("saved");
        // A deploy migrated the site's content while this editor was open: the server brought this
        // save up to date, but the canvas still shows the old shape until a reload.
        if (typeof content.v === "number" && saved.draft.v !== content.v && !migratedNotice.current) {
          migratedNotice.current = true;
          toast("The site was updated while this page was open. Your changes are saved; reload the page to keep editing.", {
            action: { label: "Reload", run: () => window.location.reload() },
          });
        }
      } catch (e: any) {
        setSaving("error");
        toast(e.message, { error: true });
      }
    }, 700);
    return () => clearTimeout(t);
  }, [content, page.id, readOnly, toast]);

  /* ----- resolve collection data for the preview ----- */
  useEffect(() => {
    const t = setTimeout(() => {
      const entry = page.templateForSlug && sampleId ? { collection: page.templateForSlug, id: sampleId } : undefined;
      api
        .post<Record<string, Record<string, unknown>>>("resolve", { nodes, entry })
        .then(setResolved)
        .catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [nodes, sampleId, page.templateForSlug]);

  /* ----- talk to the preview iframe ----- */
  const send = useCallback((msg: ToPreview) => frame.current?.contentWindow?.postMessage(msg, window.location.origin), []);
  useEffect(() => {
    if (!ready) return;
    const css = getComputedStyle(document.documentElement);
    send({ type: "ded:theme", vars: Object.fromEntries(CANVAS_TOKENS.map((t) => [t, css.getPropertyValue(t).trim()])) });
  }, [ready, send]);
  useEffect(() => {
    if (ready) send({ type: "ded:zoom", scale });
  }, [ready, scale, send]);
  useEffect(() => {
    if (ready) send({ type: "ded:tree", nodes, resolved, selectedId });
  }, [ready, nodes, resolved, selectedId, send]);

  const canPlace = useCallback(
    (type: string, to: Location): string | null => {
      if (type === LAYOUT_OUTLET) return to.parentId === null ? null : "The page content area has to stay directly in the layout";
      const c = components.get(type);
      if (!c) return "Unknown component";
      if (to.parentId === null) return c.allowIn.root ? null : `${c.label} can't be placed directly on the page`;
      if (!c.allowIn.slots) return `${c.label} can only be placed directly on the page`;
      const parent = findNode(nodes, to.parentId)?.node;
      const slotDef = parent && to.slot ? components.get(parent.type)?.slots[to.slot] : undefined;
      if (slotDef?.allow && !slotDef.allow.includes(type)) {
        return `${c.label} isn't allowed in ${components.get(parent!.type)?.label ?? "this section"}`;
      }
      return null;
    },
    [components, nodes],
  );

  const createNode = useCallback(
    (type: string): Node => {
      const c = components.get(type)!;
      const slots = Object.keys(c.slots);
      return {
        id: newId(),
        type,
        props: { ...defaultProps(c.fields), ...structuredClone(c.examples[0]?.props ?? {}) },
        ...(slots.length ? { slots: Object.fromEntries(slots.map((s) => [s, []])) } : {}),
      };
    },
    [components],
  );

  const addComponent = useCallback(
    (type: string, to?: Location) => {
      if (readOnly) return;
      let target = to;
      if (!target) {
        const sel = selectedId ? findNode(nodes, selectedId) : null;
        target = sel ? { ...sel.loc, index: sel.loc.index + 1 } : { parentId: null, slot: null, index: nodes.length };
      }
      const problem = canPlace(type, target);
      if (problem) return toast(problem, { error: true });
      const node = createNode(type);
      setNodes(insertNode(nodes, node, target));
      setSelectedId(node.id);
      // On a narrow screen the gallery covers the canvas: close it so the new component shows.
      setDrawer(null);
    },
    [readOnly, selectedId, nodes, canPlace, toast, createNode, setNodes],
  );

  const remove = useCallback(
    (id: string) => {
      if (findNode(nodes, id)?.node.type === LAYOUT_OUTLET) return toast("The page content area can't be removed: it's where each page goes", { error: true });
      const prev = nodes;
      setNodes(removeNode(nodes, id));
      setSelectedId(null);
      toast("Component removed", { action: { label: "Undo", run: () => commit({ ...content, nodes: prev }) } });
    },
    [nodes, setNodes, toast, commit, content],
  );

  const duplicate = useCallback(
    (id: string) => {
      if (findNode(nodes, id)?.node.type === LAYOUT_OUTLET) return;
      const r = duplicateNode(nodes, id);
      setNodes(r.nodes);
      setSelectedId(r.newId);
    },
    [nodes, setNodes],
  );

  const shift = useCallback(
    (id: string, d: -1 | 1) => {
      const hit = findNode(nodes, id);
      if (!hit) return;
      const index = hit.loc.index + (d === 1 ? 2 : -1);
      if (index < 0) return;
      setNodes(moveNode(nodes, id, { ...hit.loc, index }));
    },
    [nodes, setNodes],
  );

  const onKey = useCallback(
    (key: string, meta: boolean, shiftKey: boolean) => {
      if (readOnly) return;
      if (meta && key.toLowerCase() === "z") return shiftKey ? redo() : undo();
      if (meta && key.toLowerCase() === "y") return redo();
      if (meta && key.toLowerCase() === "d" && selectedId) return duplicate(selectedId);
      if ((key === "Delete" || key === "Backspace") && selectedId) return remove(selectedId);
      if (key === "Escape") return setSelectedId(null);
    },
    [readOnly, undo, redo, duplicate, remove, selectedId],
  );

  useEffect(() => {
    const onMsg = (e: MessageEvent<FromPreview>) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow) return;
      const msg = e.data;
      if (msg.type === "ded:ready") setReady(true);
      else if (msg.type === "ded:select") {
        setSelectedId(msg.id);
        // Narrow screens: tapping a component opens its settings.
        if (msg.id && narrow) setDrawer("right");
      } else if (msg.type === "ded:drop") {
        if (msg.item.kind === "new") addComponent(msg.item.component, msg.to);
        else {
          const moving = findNode(nodes, msg.item.id)?.node;
          if (!moving) return;
          const problem = canPlace(moving.type, msg.to);
          if (problem) return toast(problem, { error: true });
          setNodes(moveNode(nodes, msg.item.id, msg.to));
        }
      } else if (msg.type === "ded:key") {
        // Keys pressed in the canvas: as in the admin document, Escape first closes an open drawer.
        if (msg.key === "Escape" && drawer) setDrawer(null);
        else onKey(msg.key, msg.meta, msg.shift);
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [addComponent, nodes, canPlace, toast, setNodes, onKey, narrow, drawer]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
      // A dialog is open: its keys (Escape, Enter, Backspace) are not editor shortcuts.
      if (document.querySelector('[aria-modal="true"]')) return;
      if ((e.metaKey || e.ctrlKey) && ["z", "y", "d"].includes(e.key.toLowerCase())) e.preventDefault();
      onKey(e.key, e.metaKey || e.ctrlKey, e.shiftKey);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onKey]);

  /* ----- publish ----- */
  const [publishing, setPublishing] = useState(false);
  const publish = async () => {
    setPublishing(true);
    try {
      await api.patch(`pages/${page.id}`, { draft: content });
      setPage(await api.post<PageRecord>(`pages/${page.id}/publish`));
      // Publishing a template puts its collection's entries live; the admin shows that state.
      if (page.templateFor) await refreshCollections();
      setSaving("saved");
      toast("Published");
    } catch (e: any) {
      toast(e.message, { error: true });
    } finally {
      setPublishing(false);
    }
  };

  const selected = selectedId ? findNode(nodes, selectedId)?.node ?? null : null;
  const selectedMeta = selected ? components.get(selected.type) : undefined;
  const liveUrl = page.isLayout ? "/" : page.path ?? (templateCollection?.basePath && sampleEntries.find((e) => e.id === sampleId)?.slug ? entryPath(templateCollection.basePath, sampleEntries.find((e) => e.id === sampleId)!.slug!) : null);

  return (
    <div className="editor" data-drawer={drawer ?? undefined}>
      <header className="editor-top">
        <Button variant="ghost" icon onClick={() => router.push(href("pages"))} aria-label="Back to pages">
          <ArrowLeft />
        </Button>
        <div className="editor-title">
          <div className="title">{page.title}</div>
          <div className="xs muted">{page.isLayout ? "Around every page" : page.path ?? `Template for ${templateCollection?.name ?? "collection"}`}</div>
        </div>
        <StatusBadge status={saving === "saving" ? "changed" : page.status} />
        <span className="xs muted editor-status" aria-live="polite">
          {saving === "saving" ? "Saving…" : saving === "saved" ? "Draft saved" : saving === "error" ? "Not saved" : ""}
        </span>
        <span className="spacer" />
        {/* Phones: the tools below go to a second row */}
        <span className="editor-break" aria-hidden />
        {templateCollection && (
          <label className="row small editor-sample">
            <span className="editor-sample-label">Preview with</span>
            <select className="select" aria-label="Preview with" value={sampleId ?? ""} onChange={(e) => setSampleId(e.target.value || null)}>
              {sampleEntries.length === 0 && <option value="">No entries yet</option>}
              {sampleEntries.map((e) => (
                <option key={e.id} value={e.id}>
                  {String((templateCollection.titleField && e.data[templateCollection.titleField]) || e.slug || e.id.slice(0, 8))}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="seg" role="group" aria-label="Preview width">
          {(
            [
              ["desktop", Monitor],
              ["laptop", Laptop],
              ["tablet", Tablet],
              ["mobile", Smartphone],
            ] as const
          ).map(([d, Icon]) => (
            <button key={d} aria-pressed={device === d} aria-label={d} title={`${d} (${WIDTHS[d]}px)`} onClick={() => setDevice(d)}>
              <Icon />
            </button>
          ))}
        </div>
        {scale < 1 && (
          <span className="small muted editor-zoom" title={`Shown at ${Math.round(scale * 100)}% to fit a ${deviceWidth}px wide ${device} screen`}>
            {Math.round(scale * 100)}%
          </span>
        )}
        <Button variant="ghost" icon onClick={undo} disabled={!hist.past.length || readOnly} aria-label="Undo" title="Undo (Ctrl/Cmd+Z)">
          <Undo2 />
        </Button>
        <Button variant="ghost" icon onClick={redo} disabled={!hist.future.length || readOnly} aria-label="Redo" title="Redo (Ctrl/Cmd+Shift+Z)">
          <Redo2 />
        </Button>
        {liveUrl && page.published && (
          <a className="btn btn-ghost editor-live" href={liveUrl} target="_blank" rel="noreferrer" aria-label="View live" title="View live">
            <ExternalLink /> <span className="btn-label">View live</span>
          </a>
        )}
        <Button
          variant="ghost"
          icon
          className="editor-drawer-toggle"
          aria-label="Components and layers"
          title="Components and layers"
          aria-expanded={drawer === "left"}
          aria-controls="editor-left"
          onClick={() => setDrawer(drawer === "left" ? null : "left")}
        >
          <LayersIcon />
        </Button>
        <Button
          variant="ghost"
          icon
          className="editor-drawer-toggle"
          aria-label="Settings"
          title={selected ? "Component settings" : "Page settings"}
          aria-expanded={drawer === "right"}
          aria-controls="editor-right"
          onClick={() => setDrawer(drawer === "right" ? null : "right")}
        >
          <SlidersHorizontal />
        </Button>
        {!readOnly && (
          <Button variant="primary" onClick={publish} disabled={publishing || page.status === "published"}>
            {publishing ? "Publishing…" : page.status === "published" ? "Published" : "Publish"}
          </Button>
        )}
      </header>
      <div className="editor-body">
        <div className="editor-backdrop" aria-hidden onClick={() => setDrawer(null)} />
        <aside className="panel left" id="editor-left" aria-label="Components">
          <div className="panel-tabs" role="tablist">
            <button className="panel-tab" role="tab" aria-selected={leftTab === "add"} onClick={() => setLeftTab("add")}>
              Add
            </button>
            <button className="panel-tab" role="tab" aria-selected={leftTab === "layers"} onClick={() => setLeftTab("layers")}>
              Layers
            </button>
            <Button variant="ghost" icon size="sm" className="drawer-close" onClick={() => setDrawer(null)} aria-label="Close panel">
              <X />
            </Button>
          </div>
          {leftTab === "add" ? (
            <Gallery components={meta.components} onAdd={(t) => addComponent(t)} disabled={readOnly} />
          ) : (
            <div className="panel-scroll">
              <Layers
                nodes={nodes}
                components={components}
                selectedId={selectedId}
                onSelect={(nid) => {
                  setSelectedId(nid);
                  send({ type: "ded:select", id: nid });
                }}
                onShift={shift}
                onDuplicate={duplicate}
                onRemove={remove}
                readOnly={readOnly}
              />
              {nodes.length === 0 && <p className="small muted">The page is empty. Add components from the Add tab.</p>}
            </div>
          )}
        </aside>
        <div className="canvas" ref={canvasEl}>
          <div className="canvas-frame" style={phone ? undefined : { width: deviceWidth * scale }}>
            <iframe
              ref={frame}
              src="/cms-preview"
              title="Page preview"
              style={
                phone
                  ? undefined
                  : {
                      width: deviceWidth,
                      height: canvasBox ? canvasBox.h / scale : "100%",
                      transform: scale < 1 ? `scale(${scale})` : undefined,
                    }
              }
            />
          </div>
        </div>
        <aside className="panel right" id="editor-right" aria-label="Properties">
          <div className="drawer-bar">
            <strong className="small">{selected ? "Component" : page.isLayout ? "Site layout" : "Page settings"}</strong>
            <Button variant="ghost" icon size="sm" onClick={() => setDrawer(null)} aria-label="Close panel">
              <X />
            </Button>
          </div>
          {selected && selectedMeta ? (
            <>
              <div className="card-header" style={{ padding: "10px 12px" }}>
                <div style={{ minWidth: 0 }}>
                  <h2 style={{ fontSize: 14 }}>{selectedMeta.label}</h2>
                  {selectedMeta.description && <p className="xs muted">{selectedMeta.description}</p>}
                </div>
                <div className="row" style={{ gap: 2 }}>
                  <Button size="sm" variant="ghost" icon aria-label="Duplicate" title="Duplicate (Ctrl/Cmd+D)" onClick={() => duplicate(selected.id)} disabled={readOnly}>
                    <Copy />
                  </Button>
                  <Button size="sm" variant="ghost" icon aria-label="Delete" title="Delete (Del)" onClick={() => remove(selected.id)} disabled={readOnly}>
                    <Trash2 />
                  </Button>
                </div>
              </div>
              <fieldset className="panel-scroll" disabled={readOnly} style={{ border: 0, margin: 0 }}>
                {Object.entries(selectedMeta.fields).map(([key, field]) => (
                  <FieldInput
                    key={`${selected.id}:${key}`}
                    name={key}
                    field={field}
                    value={selected.props[key]}
                    bind={bind}
                    onChange={(v) => setNodes(updateProps(nodes, selected.id, { [key]: v }), `${selected.id}:${key}`)}
                  />
                ))}
                {Object.keys(selectedMeta.fields).length === 0 && <p className="small muted">This component has no settings.</p>}
              </fieldset>
            </>
          ) : selected?.type === LAYOUT_OUTLET ? (
            <div className="panel-scroll">
              <h2 style={{ fontSize: 14 }}>Page content</h2>
              <p className="small muted">
                Each page's own components appear here. Put components above it for the header and below it for the footer.
                You can move it, but not remove it.
              </p>
            </div>
          ) : selected ? (
            <div className="panel-scroll">
              <div className="notice">This component no longer exists in the code. You can delete it.</div>
              <Button variant="danger" onClick={() => remove(selected.id)}>
                <Trash2 /> Delete
              </Button>
            </div>
          ) : (
            <PageSettings
              page={page}
              seo={content.seo}
              readOnly={readOnly}
              onSeo={(seo) => commit({ ...content, seo }, "seo")}
              onPage={setPage}
              bind={bind}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

/* ---------- Gallery: Storybook-like previews of every component ---------- */

function Gallery({ components, onAdd, disabled }: { components: ComponentMeta[]; onAdd: (type: string) => void; disabled: boolean }) {
  const [q, setQ] = useState("");
  const filtered = components.filter((c) =>
    [c.label, c.name, c.category, c.description ?? ""].join(" ").toLowerCase().includes(q.trim().toLowerCase()),
  );
  const groups = new Map<string, ComponentMeta[]>();
  for (const c of filtered) groups.set(c.category, [...(groups.get(c.category) ?? []), c]);
  return (
    <div className="panel-scroll">
      <div className="row" style={{ position: "relative" }}>
        <Search size={14} style={{ position: "absolute", left: 10, color: "var(--cms-color-text-muted)" }} />
        <input className="input" style={{ paddingLeft: 30 }} placeholder="Search components" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search components" />
      </div>
      <p className="xs muted">Drag onto the page, or click to add below the selected component.</p>
      {[...groups].map(([cat, list]) => (
        <div className="gallery-group" key={cat}>
          <h3>{cat}</h3>
          {list.map((c) => (
            <button
              key={c.name}
              className="gallery-item"
              draggable={!disabled}
              disabled={disabled}
              onDragStart={(e) => {
                e.dataTransfer.setData(DRAG_NEW, c.name);
                e.dataTransfer.effectAllowed = "copy";
              }}
              onClick={() => onAdd(c.name)}
              title={c.description}
            >
              <div className="gallery-thumb" aria-hidden>
                <iframe src={`/cms-preview?component=${encodeURIComponent(c.name)}&example=0`} loading="lazy" tabIndex={-1} title="" />
              </div>
              <div className="gallery-meta">
                <strong>{c.label}</strong>
                {c.description && <span className="xs muted">{c.description}</span>}
                {c.examples.length > 1 && <span className="xs muted">{c.examples.length} variants</span>}
              </div>
            </button>
          ))}
        </div>
      ))}
      {filtered.length === 0 && <p className="small muted">No components match “{q}”.</p>}
    </div>
  );
}

/* ---------- Layers: the page as a tree ---------- */

function Layers(props: {
  nodes: Node[];
  components: Map<string, ComponentMeta>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onShift: (id: string, d: -1 | 1) => void;
  onDuplicate: (id: string) => void;
  onRemove: (id: string) => void;
  readOnly: boolean;
}) {
  const { nodes, components, selectedId } = props;
  return (
    <ul className="layers" role="tree">
      {nodes.map((n, i) => {
        const c = components.get(n.type);
        return (
          <li key={n.id} role="treeitem" aria-selected={selectedId === n.id}>
            <div className="layer" aria-selected={selectedId === n.id} onClick={() => props.onSelect(n.id)}>
              <span className="name">{n.type === LAYOUT_OUTLET ? "Page content" : c?.label ?? n.type}</span>
              {!props.readOnly && (
                <span className="actions" onClick={(e) => e.stopPropagation()}>
                  <button aria-label="Move up" disabled={i === 0} onClick={() => props.onShift(n.id, -1)}>
                    <ChevronUp />
                  </button>
                  <button aria-label="Move down" disabled={i === nodes.length - 1} onClick={() => props.onShift(n.id, 1)}>
                    <ChevronDown />
                  </button>
                  {n.type !== LAYOUT_OUTLET && (
                    <>
                      <button aria-label="Duplicate" onClick={() => props.onDuplicate(n.id)}>
                        <Copy />
                      </button>
                      <button aria-label="Delete" onClick={() => props.onRemove(n.id)}>
                        <Trash2 />
                      </button>
                    </>
                  )}
                </span>
              )}
            </div>
            {c &&
              Object.entries(c.slots).map(([slot, def]) => (
                <div key={slot} style={{ paddingLeft: 12 }}>
                  <div className="slot-label">{def.label ?? slot}</div>
                  <Layers {...props} nodes={n.slots?.[slot] ?? []} />
                </div>
              ))}
          </li>
        );
      })}
    </ul>
  );
}

/* ---------- Page settings (shown when nothing is selected) ---------- */

function PageSettings({
  page,
  seo,
  readOnly,
  onSeo,
  onPage,
  bind,
}: {
  page: PageRecord;
  seo: SeoData;
  readOnly: boolean;
  onSeo: (s: SeoData) => void;
  onPage: (p: PageRecord) => void;
  bind?: BindOptions;
}) {
  const seoBind = bind ? { ...bind, tokensOnly: true } : undefined;
  const { toast, confirm, refreshCollections } = useAdmin();
  const router = useRouter();
  const [title, setTitle] = useState(page.title);
  const [path, setPath] = useState(page.path ?? "");
  const saveMeta = async () => {
    try {
      onPage(await api.patch<PageRecord>(`pages/${page.id}`, page.templateFor ? { title } : { title, path }));
      toast("Page settings saved");
    } catch (e: any) {
      toast(e.message, { error: true });
    }
  };
  const action = async (what: "unpublish" | "revert") => {
    try {
      const p = await api.post<PageRecord>(`pages/${page.id}/${what}`);
      onPage(p);
      if (page.templateFor) await refreshCollections();
      if (what === "revert") window.location.reload();
      else toast("Unpublished");
    } catch (e: any) {
      toast(e.message, { error: true });
    }
  };
  return (
    <fieldset className="panel-scroll" disabled={readOnly} style={{ border: 0, margin: 0 }}>
      <h2 style={{ fontSize: 14 }}>{page.isLayout ? "Site layout" : "Page settings"}</h2>
      <p className="xs muted">
        {page.isLayout
          ? "Components above “Page content” form the header, those below it the footer. They show on every page once you publish."
          : "Select a component on the page to edit it."}
      </p>
      <FormField label="Title" htmlFor="ps-title">
        <input id="ps-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
      </FormField>
      {page.path !== null && (
        <FormField label="URL path" htmlFor="ps-path">
          <input id="ps-path" className="input" value={path} onChange={(e) => setPath(e.target.value)} />
        </FormField>
      )}
      <div>
        <Button size="sm" onClick={saveMeta} disabled={title === page.title && path === (page.path ?? "")}>
          {page.path !== null ? "Save title and path" : "Save title"}
        </Button>
      </div>
      {!page.isLayout && (
        <>
      <hr style={{ border: 0, borderTop: "1px solid var(--cms-color-border)", width: "100%" }} />
      <h2 style={{ fontSize: 14 }}>SEO</h2>
      <FieldInput
        name="seoTitle"
        field={{ type: "text", label: "Search title", description: page.templateFor ? "Leave empty to use the entry's title." : "Leave empty to use the page title." }}
        value={seo.title ?? ""}
        bind={seoBind}
        onChange={(v) => onSeo({ ...seo, title: v as string })}
      />
      <FieldInput
        name="seoDescription"
        field={{ type: "textarea", label: "Search description", description: "Around 150 characters works best." }}
        value={seo.description ?? ""}
        bind={seoBind}
        onChange={(v) => onSeo({ ...seo, description: v as string })}
      />
      <FieldInput
        name="seoImage"
        field={{ type: "image", label: "Share image" }}
        value={seo.image ?? null}
        onChange={(v) => onSeo({ ...seo, image: v ? { id: (v as ImageValue).id, url: (v as ImageValue).url } : null })}
      />
      <label className="row small">
        <Switch checked={!!seo.noIndex} onChange={(b) => onSeo({ ...seo, noIndex: b })} label="Hide from search engines" />
        Hide from search engines
      </label>
        </>
      )}
      <hr style={{ border: 0, borderTop: "1px solid var(--cms-color-border)", width: "100%" }} />
      <div className="stack" style={{ gap: 8 }}>
        {page.status === "changed" && (
          <Button size="sm" onClick={() => action("revert")}>
            Discard changes since last publish
          </Button>
        )}
        {page.published && (
          <Button size="sm" onClick={() => action("unpublish")}>
            Unpublish
          </Button>
        )}
        <Button
          size="sm"
          variant="danger"
          onClick={async () => {
            const ok = await confirm({
              title: `Delete “${page.title}”?`,
              message: "This cannot be undone.",
              confirmLabel: page.isLayout ? "Delete layout" : "Delete page",
              danger: true,
            });
            if (!ok) return;
            try {
              await api.del(`pages/${page.id}`);
              router.push(href("pages"));
            } catch (e: any) {
              toast(e.message, { error: true });
            }
          }}
        >
          <Trash2 /> {page.isLayout ? "Delete layout" : "Delete page"}
        </Button>
      </div>
    </fieldset>
  );
}
