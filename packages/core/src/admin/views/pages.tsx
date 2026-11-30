"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, LayoutTemplate, PanelsTopLeft, Plus } from "lucide-react";
import { api, type PageRecord } from "../api";
import { Button, Dialog, Empty, FormField, Link, Loading, PageHeader, StatusBadge, formatDate, href, useAdmin, useLoad } from "../ui";

export function PagesList() {
  const { user } = useAdmin();
  const { data, error, loading } = useLoad("pages", () => api.get<PageRecord[]>("pages"));
  const [creating, setCreating] = useState(false);
  const router = useRouter();
  const canEdit = user.role !== "viewer";
  const pages = data?.filter((p) => p.path !== null) ?? [];
  const layout = data?.find((p) => p.isLayout);
  const setUpLayout = async () => {
    const page = await api.post<PageRecord>("pages/layout");
    router.push(href(`pages/${page.id}`));
  };
  const templates = data?.filter((p) => p.templateFor) ?? [];

  return (
    <div className="page">
      <PageHeader
        title="Pages"
        actions={
          canEdit && (
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus /> New page
            </Button>
          )
        }
      />
      {error && <div className="notice error">{error}</div>}
      {loading && !data ? (
        <Loading />
      ) : (
        <div className="card">
          {pages.length === 0 ? (
            <Empty icon={<FileText />} title="No pages yet">
              <p>Create your first page and start adding components.</p>
              {canEdit && (
                <Button variant="primary" onClick={() => setCreating(true)}>
                  <Plus /> New page
                </Button>
              )}
            </Empty>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Path</th>
                  <th>Status</th>
                  <th>Last edited</th>
                </tr>
              </thead>
              <tbody>
                {pages.map((p) => (
                  <tr key={p.id} className="clickable" onClick={() => router.push(href(`pages/${p.id}`))}>
                    <td>
                      <Link to={`pages/${p.id}`} className="row-link" onClick={(e) => e.stopPropagation()}>
                        {p.title}
                      </Link>
                    </td>
                    <td className="muted">{p.path}</td>
                    <td>
                      <StatusBadge status={p.status} />
                    </td>
                    <td className="muted small">{formatDate(p.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {data && (
        <div className="card">
          <div className="card-header">
            <h2>Site layout</h2>
            <span className="muted small">Header, footer and everything else around every page</span>
          </div>
          {layout ? (
            <table className="table">
              <tbody>
                <tr className="clickable" onClick={() => router.push(href(`pages/${layout.id}`))}>
                  <td>
                    <Link to={`pages/${layout.id}`} className="row-link row" onClick={(e) => e.stopPropagation()}>
                      <PanelsTopLeft size={16} /> {layout.title}
                    </Link>
                  </td>
                  <td>
                    <StatusBadge status={layout.status} />
                  </td>
                  <td className="muted small">{formatDate(layout.updatedAt)}</td>
                </tr>
              </tbody>
            </table>
          ) : (
            <Empty icon={<PanelsTopLeft />} title="No site layout yet">
              <p>Build the header and footer once, and they show on every page.</p>
              {canEdit && (
                <Button variant="primary" onClick={setUpLayout}>
                  <Plus /> Set up the site layout
                </Button>
              )}
            </Empty>
          )}
        </div>
      )}
      {templates.length > 0 && (
        <div className="card">
          <div className="card-header">
            <h2>Collection templates</h2>
            <span className="muted small">The layout every entry of a collection uses</span>
          </div>
          <table className="table">
            <tbody>
              {templates.map((p) => (
                <tr key={p.id} className="clickable" onClick={() => router.push(href(`pages/${p.id}`))}>
                  <td>
                    <span className="row">
                      <LayoutTemplate size={16} /> {p.title}
                    </span>
                  </td>
                  <td>
                    <StatusBadge status={p.status} />
                  </td>
                  <td className="muted small">{formatDate(p.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && <NewPageDialog onClose={() => setCreating(false)} />}
    </div>
  );
}

function NewPageDialog({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [path, setPath] = useState("/");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const auto = (t: string) =>
    "/" +
    t
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  const submit = async () => {
    try {
      const page = await api.post<PageRecord>("pages", { title, path });
      router.push(href(`pages/${page.id}`));
    } catch (e: any) {
      setError(e.message);
    }
  };
  return (
    <Dialog
      title="New page"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={!title.trim()}>
            Create page
          </Button>
        </>
      }
    >
      <FormField label="Title" required htmlFor="np-title">
        <input
          id="np-title"
          className="input"
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            if (!touched) setPath(auto(e.target.value));
          }}
          onKeyDown={(e) => e.key === "Enter" && submit()}
        />
      </FormField>
      <FormField label="URL path" htmlFor="np-path" help="Use / for the home page.">
        <input
          id="np-path"
          className="input"
          value={path}
          onChange={(e) => {
            setTouched(true);
            setPath(e.target.value);
          }}
        />
      </FormField>
      {error && <div className="notice error">{error}</div>}
    </Dialog>
  );
}
