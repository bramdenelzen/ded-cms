"use client";

import { useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Database, FileText, Globe, Image as ImageIcon, Inbox as InboxIcon, LogOut, Settings, Users as UsersIcon } from "lucide-react";
import type { AdminMeta } from "../shared/config";
import { api, type Collection, type Inbox, type User } from "./api";
import { BASE, Button, Ctx, FormField, Link, Loading, href, useToasts, type AdminCtx } from "./ui";
import { PagesList } from "./views/pages";
import { PageEditor } from "./views/editor";
import { CollectionsList, CollectionView } from "./views/collections";
import { SchemaEditor } from "./views/schema";
import { EntryEdit } from "./views/entry";
import { MediaLibrary } from "./views/media";
import { UsersView, AccountView } from "./views/users";
import { InboxView } from "./views/inbox";

/** The whole admin panel. Mount it from `app/(cms)/admin/[[...path]]/page.tsx`. */
export function AdminRoot({ meta, path }: { meta: AdminMeta; path: string[] }) {
  const [state, setState] = useState<{ user: User | null; needsSetup: boolean } | null>(null);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [inboxes, setInboxes] = useState<Inbox[]>([]);
  const { toast, view: toasts } = useToasts();

  useEffect(() => {
    api
      .get<{ user: User | null; needsSetup: boolean }>("auth/me")
      .then(setState)
      .catch(() => setState({ user: null, needsSetup: false }));
  }, []);

  const refreshCollections = useCallback(async () => {
    setCollections(await api.get<Collection[]>("collections"));
  }, []);
  const refreshInboxes = useCallback(async () => {
    setInboxes(await api.get<Inbox[]>("inbox"));
  }, []);
  useEffect(() => {
    if (state?.user) refreshCollections().catch(() => {});
  }, [state?.user, refreshCollections]);
  // Inboxes fill up while the admin is open (form submissions), so poll the unread counts.
  useEffect(() => {
    if (!state?.user) return;
    refreshInboxes().catch(() => {});
    const t = setInterval(() => refreshInboxes().catch(() => {}), 60_000);
    return () => clearInterval(t);
  }, [state?.user, refreshInboxes]);

  if (!state) return <Loading />;
  if (!state.user) {
    return (
      <>
        <AuthScreen meta={meta} setup={state.needsSetup} onDone={(user) => setState({ user, needsSetup: false })} />
        {toasts}
      </>
    );
  }

  const ctx: AdminCtx = {
    meta,
    user: state.user,
    setUser: (user) => setState({ user, needsSetup: false }),
    collections,
    refreshCollections,
    inboxes,
    refreshInboxes,
    toast,
  };

  const [section, a, b] = path;
  let content: ReactNode;
  let fullscreen = false;
  if (section === "pages" && a) {
    content = <PageEditor id={a} />;
    fullscreen = true;
  } else if (section === "collections" && a && b === "schema") content = <SchemaEditor slug={a} />;
  else if (section === "collections" && a && b) content = <EntryEdit slug={a} id={b === "new" ? null : b} />;
  else if (section === "collections" && a) content = <CollectionView slug={a} />;
  else if (section === "collections") content = <CollectionsList />;
  else if (section === "inbox" && a) content = <InboxView slug={a} />;
  else if (section === "media") content = <MediaLibrary />;
  else if (section === "users") content = <UsersView />;
  else if (section === "account") content = <AccountView />;
  else content = <PagesList />;

  return (
    <Ctx.Provider value={ctx}>
      {fullscreen ? content : <Shell>{content}</Shell>}
      {toasts}
    </Ctx.Provider>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const ctx = useContextSafe();
  const { meta, user, collections, inboxes } = ctx;
  const current = (to: string) => (pathname === href(to) || pathname.startsWith(href(to) + "/") ? "page" : undefined);
  const lists = collections.filter((c) => c.kind === "collection");
  const globals = collections.filter((c) => c.kind === "global");
  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Main">
        <div className="brand">
          {meta.admin.logo ? <img src={adminLogo(meta.admin)} alt="" /> : null}
          <span>{meta.admin.name}</span>
        </div>
        <Link to="pages" className="nav-link" aria-current={current("pages") ?? (pathname === BASE ? "page" : undefined)}>
          <FileText /> Pages
        </Link>
        <Link to="media" className="nav-link" aria-current={current("media")}>
          <ImageIcon /> Media
        </Link>
        {inboxes.length > 0 && <div className="nav-label">Inbox</div>}
        {inboxes.map((i) => (
          <Link key={i.slug} to={`inbox/${i.slug}`} className="nav-link" aria-current={current(`inbox/${i.slug}`)}>
            <InboxIcon /> <span className="nav-text">{i.name}</span>
            {i.unread > 0 && (
              <span className="nav-count" aria-label={`${i.unread} unread`}>
                {i.unread}
              </span>
            )}
          </Link>
        ))}
        <div className="nav-label">Collections</div>
        {lists.map((c) => (
          <Link key={c.slug} to={`collections/${c.slug}`} className="nav-link" aria-current={current(`collections/${c.slug}`)}>
            <Database /> {c.name}
          </Link>
        ))}
        {globals.length > 0 && <div className="nav-label">Globals</div>}
        {globals.map((c) => (
          <Link key={c.slug} to={`collections/${c.slug}`} className="nav-link" aria-current={current(`collections/${c.slug}`)}>
            <Globe /> {c.name}
          </Link>
        ))}
        <Link to="collections" className="nav-link muted" aria-current={pathname === href("collections") ? "page" : undefined}>
          <Settings /> Manage collections
        </Link>
        <div className="sidebar-footer">
          {user.role === "admin" && (
            <Link to="users" className="nav-link" aria-current={current("users")}>
              <UsersIcon /> Users
            </Link>
          )}
          <Link to="account" className="nav-link" aria-current={current("account")}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{user.name || user.email}</span>
          </Link>
          <button
            className="nav-link"
            style={{ border: "none", background: "none", font: "inherit", cursor: "pointer", textAlign: "left" }}
            onClick={async () => {
              await api.post("auth/logout");
              ctx.setUser(null);
              router.push(BASE);
            }}
          >
            <LogOut /> Log out
          </button>
        </div>
      </nav>
      <main className="main">{children}</main>
    </div>
  );
}

function useContextSafe() {
  return useContext(Ctx)!;
}

function AuthScreen({ meta, setup, onDone }: { meta: AdminMeta; setup: boolean; onDone: (u: User) => void }) {
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ user: User }>(setup ? "auth/setup" : "auth/login", form);
      onDone(r.user);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="auth">
      <form className="card" onSubmit={submit}>
        <div className="card-body">
          <div className="brand" style={{ padding: 0 }}>
            {meta.admin.logo ? <img src={adminLogo(meta.admin)} alt="" /> : null}
            <span>{meta.admin.name}</span>
          </div>
          <div>
            <h1 style={{ fontSize: 20 }}>{setup ? "Create the first admin" : "Log in"}</h1>
            <p className="muted small">{setup ? "This account can invite everyone else." : meta.admin.login?.tagline ?? "Welcome back."}</p>
          </div>
          {setup && (
            <FormField label="Name" htmlFor="name">
              <input id="name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" />
            </FormField>
          )}
          <FormField label="Email" htmlFor="email">
            <input id="email" type="email" required className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" />
          </FormField>
          <FormField label="Password" htmlFor="password" help={setup ? "At least 8 characters." : undefined}>
            <input
              id="password"
              type="password"
              required
              minLength={setup ? 8 : undefined}
              className="input"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              autoComplete={setup ? "new-password" : "current-password"}
            />
          </FormField>
          {error && <div className="notice error">{error}</div>}
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? "Please wait…" : setup ? "Create account" : "Log in"}
          </Button>
        </div>
      </form>
    </div>
  );
}

/** The logo for the admin's colour mode: `logo.dark` on a dark admin when it is set. */
function adminLogo(admin: AdminMeta["admin"]): string | undefined {
  const logo = admin.logo;
  if (!logo) return undefined;
  return admin.theme?.mode === "dark" ? (logo.dark ?? logo.light) : logo.light;
}
