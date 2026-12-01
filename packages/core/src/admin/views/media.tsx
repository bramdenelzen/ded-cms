"use client";

import { useRef, useState } from "react";
import { FileIcon, RefreshCw, Trash2, X } from "lucide-react";
import { api, type MediaRecord } from "../api";
import { UploadZone, uploadFile } from "../fields";
import { Button, FormField, Loading, PageHeader, useAdmin, useLoad } from "../ui";

export function MediaLibrary() {
  const { user, toast, confirm } = useAdmin();
  const { data, reload, setData } = useLoad("media", () => api.get<MediaRecord[]>("media"));
  const [selected, setSelected] = useState<MediaRecord | null>(null);
  const [alt, setAlt] = useState("");
  const replaceInput = useRef<HTMLInputElement>(null);
  const canEdit = user.role !== "viewer";
  const pick = (m: MediaRecord) => {
    setSelected(m);
    setAlt(m.alt);
  };
  return (
    <div className="page">
      <PageHeader title="Media" />
      {canEdit && <UploadZone onUploaded={(m) => setData([m, ...(data ?? [])])} />}
      {!data ? (
        <Loading />
      ) : (
        <div className={selected ? "with-aside media-aside" : undefined}>
          <div className="media-grid">
            {data.map((m) => (
              <button key={m.id} className="media-tile" aria-pressed={selected?.id === m.id} onClick={() => pick(m)}>
                <div className="img" style={m.mime.startsWith("image/") ? { backgroundImage: `url("${m.url}")` } : undefined}>
                  {!m.mime.startsWith("image/") && <FileIcon />}
                </div>
                <div className="meta">{m.filename}</div>
              </button>
            ))}
            {data.length === 0 && <p className="muted">No files yet.</p>}
          </div>
          {selected && (
            <aside className="card card-body stack aside-card" aria-label="File details">
              <Button variant="ghost" icon size="sm" className="sheet-close" onClick={() => setSelected(null)} aria-label="Close details">
                <X />
              </Button>
              {selected.mime.startsWith("image/") && <img src={selected.url} alt={selected.alt} style={{ width: "100%", borderRadius: 6 }} />}
              <div className="small">
                <strong style={{ wordBreak: "break-all" }}>{selected.filename}</strong>
                <div className="muted xs">
                  {selected.width && selected.height ? `${selected.width} × ${selected.height} · ` : ""}
                  {(selected.size / 1024).toFixed(0)} KB
                </div>
              </div>
              <FormField label="Alt text" htmlFor="m-alt" help="Describe the image for screen readers and search engines.">
                <textarea id="m-alt" className="textarea" style={{ minHeight: 64 }} value={alt} disabled={!canEdit} onChange={(e) => setAlt(e.target.value)} />
              </FormField>
              {canEdit && (
                <>
                  <Button
                    variant="primary"
                    disabled={alt === selected.alt}
                    onClick={async () => {
                      const m = await api.patch<MediaRecord>(`media/${selected.id}`, { alt });
                      setSelected(m);
                      setData(data.map((x) => (x.id === m.id ? m : x)));
                      toast("Saved");
                    }}
                  >
                    Save
                  </Button>
                  <a className="btn" href={selected.url} target="_blank" rel="noreferrer">
                    Open file
                  </a>
                  <Button title="Every page and entry that uses this file shows the new one" onClick={() => replaceInput.current?.click()}>
                    <RefreshCw /> Replace file
                  </Button>
                  <input
                    ref={replaceInput}
                    type="file"
                    hidden
                    aria-label="Replace file"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      try {
                        const m = await uploadFile(file, selected.id);
                        setSelected(m);
                        setData(data.map((x) => (x.id === m.id ? m : x)));
                        toast("File replaced");
                      } catch (err: any) {
                        toast(err.message, { error: true });
                      }
                    }}
                  />
                  <Button
                    variant="danger"
                    onClick={async () => {
                      const ok = await confirm({
                        title: `Delete “${selected.filename}”?`,
                        message: "Pages that use it will show no image. This cannot be undone.",
                        confirmLabel: "Delete file",
                        danger: true,
                      });
                      if (!ok) return;
                      try {
                        await api.del(`media/${selected.id}`);
                        setSelected(null);
                        reload();
                        toast("File deleted");
                      } catch (err: any) {
                        toast(err.message, { error: true });
                      }
                    }}
                  >
                    <Trash2 /> Delete
                  </Button>
                </>
              )}
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
