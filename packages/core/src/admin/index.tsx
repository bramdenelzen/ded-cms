"use client";

import { Suspense, createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Activity, Database, FileText, Globe, Image as ImageIcon, Inbox as InboxIcon, LayoutGrid, LogOut, Menu, Settings, Users as UsersIcon, X } from "lucide-react";
import type { AdminMeta } from "../shared/config";
import { matchAdminPage, roleAllows, type AdminPageMeta } from "../shared/admin-pages";
import { api, type Collection, type Inbox, type User } from "./api";
import { BASE, Button, Ctx, FormField, Link, Loading, href, useConfirm, useToasts, type AdminCtx } from "./ui";
import { PagesList } from "./views/pages";
import { PageEditor } from "./views/editor";
import { CollectionsList, CollectionView } from "./views/collections";
import { SchemaEditor } from "./views/schema";
import { EntryEdit } from "./views/entry";
import { MediaLibrary } from "./views/media";
import { UsersView, AccountView } from "./views/users";
import { InboxView } from "./views/inbox";
import { HealthView } from "./views/health";

/** Set by `AdminProvider`, so `AdminRoot` knows the layout already holds the shell. */
const InProvider = createContext(false);

/**
 * Everything that has to survive navigation inside the admin: the session, the collection and
 * inbox lists, toasts and the sidebar. `AdminLayout` renders it, because Next.js keeps layouts
 * mounted across navigations but renders a fresh page for every new `[[...path]]`. Keeping this
 * in the page made each sidebar click drop back to a full-screen "Loading…".
 */
export function AdminProvider({ meta, children }: { meta: AdminMeta; children: ReactNode }) {
  const [state, setState] = useState<{ user: User | null; needsSetup: boolean } | null>(null);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [inboxes, setInboxes] = useState<Inbox[]>([]);
  const { toast, view: toasts } = useToasts();
  const { confirm, view: confirmView } = useConfirm();
  const pathname = usePathname();
  const router = useRouter();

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

  const user = state?.user ?? null;
  const ctx = useMemo<AdminCtx | null>(
    () =>
      user && {
        meta,
        user,
        setUser: (user) => setState({ user, needsSetup: false }),
        collections,
        refreshCollections,
        inboxes,
        refreshInboxes,
        toast,
        confirm,
      },
    [meta, user, collections, refreshCollections, inboxes, refreshInboxes, toast, confirm],
  );

  if (!state) return <Loading />;
  if (!ctx) {
    return (
      <>
        <AuthScreen
          meta={meta}
          setup={state.needsSetup}
          onDone={(user) => {
            setState({ user, needsSetup: false });
            // Custom admin pages render on the server, which saw no session before this login.
            router.refresh();
          }}
        />
        {toasts}
      </>
    );
  }

  return (
    <InProvider.Provider value={true}>
      <Ctx.Provider value={ctx}>
        {isFullscreen(pathToSegments(pathname), meta.admin.pages) ? (
          <Suspense fallback={<Loading />}>{children}</Suspense>
        ) : (
          <Shell>
            {/* Views suspend until their first data is in. On navigation React keeps the previous
                view up meanwhile; the fallback only shows on a fresh load of the admin. */}
            <Suspense fallback={<Loading />}>{children}</Suspense>
          </Shell>
        )}
        {confirmView}
        {toasts}
      </Ctx.Provider>
    </InProvider.Provider>
  );
}

/**
 * The view for one admin URL. Mount it from `app/(cms)/admin/[[...path]]/page.tsx` (`cms.AdminPage`).
 * Inside `AdminLayout` it renders only the view; without it, it brings its own `AdminProvider`.
 */
export function AdminRoot({ meta, path, children }: { meta: AdminMeta; path: string[]; children?: ReactNode }) {
  const inProvider = useContext(InProvider);
  // A custom admin page arrives rendered by the server (`cms.AdminPage`) as children.
  const view = children !== undefined ? <>{children}</> : <AdminView path={path} />;
  return inProvider ? view : <AdminProvider meta={meta}>{view}</AdminProvider>;
}

/** Admin URL segments after `/admin`. */
function pathToSegments(pathname: string): string[] {
  return pathname.slice(BASE.length).split("/").filter(Boolean).map(decodeURIComponent);
}

/** The page editor and custom pages with `layout: "fullscreen"` take the whole window; every other view sits in the shell. */
function isFullscreen(segments: string[], pages: AdminPageMeta[]): boolean {
  const [section, a] = segments;
  if (section === "pages" && !!a) return true;
  return matchAdminPage(pages, segments)?.page.layout === "fullscreen";
}

function AdminView({ path }: { path: string[] }) {
  const [section, a, b] = path;
  if (section === "pages" && a) return <PageEditor id={a} />;
  if (section === "collections" && a && b === "schema") return <SchemaEditor slug={a} />;
  if (section === "collections" && a && b) return <EntryEdit slug={a} id={b === "new" ? null : b} />;
  if (section === "collections" && a) return <CollectionView slug={a} />;
  if (section === "collections") return <CollectionsList />;
  if (section === "inbox" && a) return <InboxView slug={a} />;
  if (section === "media") return <MediaLibrary />;
  if (section === "users") return <UsersView />;
  if (section === "health") return <HealthView />;
  if (section === "account") return <AccountView />;
  return <PagesList />;
}

function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const ctx = useContextSafe();
  const { meta, user, collections, inboxes } = ctx;
  const current = (to: string) => (pathname === href(to) || pathname.startsWith(href(to) + "/") ? "page" : undefined);
  const lists = collections.filter((c) => c.kind === "collection");
  const globals = collections.filter((c) => c.kind === "global");
  const unread = inboxes.reduce((n, i) => n + i.unread, 0);
  const customPages = meta.admin.pages.filter((p) => !p.hidden && roleAllows(user.role, p.role));
  const ungrouped = customPages.filter((p) => !p.group);
  const groups = [...new Set(customPages.flatMap((p) => (p.group ? [p.group] : [])))];
  const customLink = (p: AdminPageMeta) => (
    <Link key={p.path} to={p.path} className="nav-link" aria-current={current(p.path)}>
      {p.icon ?? <LayoutGrid />} <span className="nav-text">{p.label}</span>
    </Link>
  );
  // On narrow screens the sidebar is a drawer behind the menu button (see `.shell` in admin.css).
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => setNavOpen(false), [pathname]);
  useEffect(() => {
    if (!navOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setNavOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [navOpen]);
  const brand = (
    <>
      {meta.admin.logo ? <img src={adminLogo(meta.admin)} alt="" /> : null}
      <span>{meta.admin.name}</span>
    </>
  );
  return (
    <div className="shell" data-nav-open={navOpen || undefined}>
      <header className="topbar">
        <Button variant="ghost" icon onClick={() => setNavOpen(true)} aria-label="Open menu" aria-expanded={navOpen} aria-controls="cms-sidebar">
          <Menu />
        </Button>
        <div className="brand">{brand}</div>
        {unread > 0 && (
          <span className="nav-count" aria-label={`${unread} unread`}>
            {unread}
          </span>
        )}
      </header>
      <div className="nav-backdrop" aria-hidden onClick={() => setNavOpen(false)} />
      <nav className="sidebar" id="cms-sidebar" aria-label="Main">
        <div className="brand">
          {brand}
          <Button variant="ghost" icon className="nav-close" onClick={() => setNavOpen(false)} aria-label="Close menu">
            <X />
          </Button>
        </div>
        <Link to="pages" className="nav-link" aria-current={current("pages") ?? (pathname === BASE ? "page" : undefined)}>
          <FileText /> Pages
        </Link>
        <Link to="media" className="nav-link" aria-current={current("media")}>
          <ImageIcon /> Media
        </Link>
        {ungrouped.map(customLink)}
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
        {groups.map((group) => (
          <div key={group} role="group" aria-label={group} style={{ display: "contents" }}>
            <div className="nav-label">{group}</div>
            {customPages.filter((p) => p.group === group).map(customLink)}
          </div>
        ))}
        <div className="sidebar-footer">
          {user.role === "admin" && (
            <Link to="users" className="nav-link" aria-current={current("users")}>
              <UsersIcon /> Users
            </Link>
          )}
          {user.role === "admin" && (
            <Link to="health" className="nav-link" aria-current={current("health")}>
              <Activity /> Content health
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
