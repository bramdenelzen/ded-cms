import type { CmsConfig, ComponentMeta, PageContent } from "../shared/config";
import { toComponentMeta } from "../shared/config";
import * as auth from "./auth";
import { HttpError, SESSION_COOKIE, can, type Role, type User } from "./auth";
import * as cols from "./collections";
import * as pages from "./pages";
import * as media from "./media";
import { flush, tags } from "./tags";
import * as inbox from "./inbox";
import { ensureMigrated, sql } from "./db";
import { contentHealth } from "./content-health";
import { appliedMigrations } from "./content-migrations";
import { resolveProps } from "./resolve";
import { directReader } from "./cache";

type Ctx = { req: Request; user: User | null; parts: string[]; url: URL };
type Handler = (ctx: Ctx) => Promise<Response | unknown>;

function json(data: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(data ?? null), {
    ...init,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...init.headers },
  });
}

function cookieValue(req: Request, name: string): string | null {
  const header = req.headers.get("cookie") ?? "";
  for (const part of header.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}

function sessionCookie(req: Request, value: string, expires: Date): string {
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Expires=${expires.toUTCString()}${secure}`;
}

async function body<T = any>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
}

const isJson = (req: Request) => (req.headers.get("content-type") ?? "").includes("application/json");

function need(user: User | null, role: Role) {
  if (!user) throw new HttpError(401, "Please log in");
  if (!can(user, role)) throw new HttpError(403, "You don't have permission to do this");
}

/**
 * Build the route handlers for `app/api/cms/[...path]/route.ts`.
 * Every mutating request must carry the `x-ded-cms: 1` header (CSRF protection:
 * browsers can't send custom headers cross-site without a CORS preflight).
 */
export function createHandler(config: CmsConfig, onReady: () => Promise<void>) {
  const components = new Map<string, ComponentMeta>(config.components.map((c) => [c.name, toComponentMeta(c)]));

  const routes: [method: string, pattern: string, role: Role | "public", fn: Handler][] = [
    /* auth */
    ["GET", "auth/me", "public", async ({ user }) => ({ user, needsSetup: (await auth.countUsers()) === 0 })],
    [
      "POST",
      "auth/setup",
      "public",
      async ({ req }) => {
        if ((await auth.countUsers()) > 0) throw new HttpError(403, "Setup is already done");
        const b = await body(req);
        const user = await auth.createUser({ email: b.email, name: b.name, password: b.password, role: "admin" });
        const s = await auth.createSession(user.id);
        return json({ user }, { headers: { "set-cookie": sessionCookie(req, s.id, s.expires) } });
      },
    ],
    [
      "POST",
      "auth/login",
      "public",
      async ({ req }) => {
        const b = await body(req);
        const user = await auth.verifyLogin(String(b.email ?? ""), String(b.password ?? ""));
        if (!user) throw new HttpError(401, "Wrong email or password");
        const s = await auth.createSession(user.id);
        return json({ user }, { headers: { "set-cookie": sessionCookie(req, s.id, s.expires) } });
      },
    ],
    [
      "POST",
      "auth/logout",
      "public",
      async ({ req }) => {
        const id = cookieValue(req, SESSION_COOKIE);
        if (id) await auth.deleteSession(id);
        return json({ ok: true }, { headers: { "set-cookie": sessionCookie(req, "", new Date(0)) } });
      },
    ],

    /* users */
    ["GET", "users", "admin", () => auth.listUsers()],
    ["POST", "users", "admin", async ({ req }) => auth.createUser(await body(req))],
    ["PATCH", "users/:id", "admin", async ({ req, parts }) => auth.updateUser(parts[1], await body(req))],
    [
      "DELETE",
      "users/:id",
      "admin",
      async ({ parts, user }) => {
        if (parts[1] === user!.id) throw new HttpError(400, "You can't delete yourself");
        await auth.deleteUser(parts[1]);
        return { ok: true };
      },
    ],
    [
      "PATCH",
      "me",
      "viewer",
      async ({ req, user }) => {
        const b = await body(req);
        return auth.updateUser(user!.id, { name: b.name, password: b.password });
      },
    ],

    /* collections and schema */
    ["GET", "collections", "viewer", () => cols.listCollections()],
    ["POST", "collections", "editor", async ({ req }) => cols.createCollection(await body(req))],
    ["GET", "collections/:slug", "viewer", ({ parts }) => cols.getCollection(parts[1])],
    ["PATCH", "collections/:slug", "editor", async ({ req, parts }) => cols.updateCollection(parts[1], await body(req))],
    [
      "DELETE",
      "collections/:slug",
      "editor",
      async ({ parts }) => {
        await cols.deleteCollection(parts[1]);
        return { ok: true };
      },
    ],
    ["POST", "collections/:slug/fields", "editor", async ({ req, parts }) => cols.addField(parts[1], await body(req))],
    [
      "PUT",
      "collections/:slug/fields",
      "editor",
      async ({ req, parts }) => cols.reorderFields(parts[1], (await body(req)).keys),
    ],
    [
      "PATCH",
      "collections/:slug/fields/:key",
      "editor",
      async ({ req, parts }) => cols.updateField(parts[1], parts[3], await body(req)),
    ],
    ["GET", "collections/:slug/fields/:key/usage", "viewer", ({ parts }) => cols.fieldUsage(parts[1], parts[3])],
    ["DELETE", "collections/:slug/fields/:key", "editor", ({ parts }) => cols.deleteField(parts[1], parts[3])],
    ["POST", "collections/:slug/template", "editor", ({ parts }) => pages.createTemplatePage(parts[1])],

    /* entries */
    [
      "GET",
      "collections/:slug/entries",
      "viewer",
      ({ parts, url }) =>
        cols.listEntries(parts[1], {
          q: url.searchParams.get("q") ?? undefined,
          limit: Number(url.searchParams.get("limit") ?? 50),
          offset: Number(url.searchParams.get("offset") ?? 0),
        }),
    ],
    ["POST", "collections/:slug/entries", "editor", async ({ req, parts }) => cols.createEntry(parts[1], await body(req))],
    ["GET", "collections/:slug/global", "viewer", ({ parts }) => cols.getGlobalEntry(parts[1])],
    ["GET", "entries/:id", "viewer", ({ parts }) => cols.getEntry(parts[1])],
    ["PATCH", "entries/:id", "editor", async ({ req, parts }) => cols.updateEntry(parts[1], await body(req))],
    ["POST", "entries/:id/publish", "editor", ({ parts }) => cols.publishEntry(parts[1])],
    ["POST", "entries/:id/unpublish", "editor", ({ parts }) => cols.unpublishEntry(parts[1])],
    [
      "DELETE",
      "entries/:id",
      "editor",
      async ({ parts }) => {
        await cols.deleteEntry(parts[1]);
        return { ok: true };
      },
    ],

    /* pages */
    ["GET", "pages", "viewer", () => pages.listPages()],
    ["POST", "pages", "editor", async ({ req }) => pages.createPage(await body(req))],
    ["POST", "pages/layout", "editor", () => pages.createLayoutPage()],
    ["GET", "pages/:id", "viewer", ({ parts }) => pages.getPage(parts[1])],
    ["PATCH", "pages/:id", "editor", async ({ req, parts }) => pages.updatePage(parts[1], await body(req), { migrations: config.migrations })],
    ["POST", "pages/:id/publish", "editor", ({ parts }) => pages.publishPage(parts[1])],
    ["POST", "pages/:id/unpublish", "editor", ({ parts }) => pages.unpublishPage(parts[1])],
    ["POST", "pages/:id/revert", "editor", ({ parts }) => pages.revertPage(parts[1])],
    [
      "DELETE",
      "pages/:id",
      "editor",
      async ({ parts }) => {
        await pages.deletePage(parts[1]);
        return { ok: true };
      },
    ],

    /* content migrations and stored content the code doesn't know */
    [
      "GET",
      "health",
      "admin",
      async () => ({ ...(await contentHealth(config)), applied: await appliedMigrations(sql()) }),
    ],

    /* site cache: clear everything, e.g. after restoring a database backup */
    [
      "POST",
      "cache/clear",
      "admin",
      async () => {
        flush([tags.all()]);
        return { ok: true };
      },
    ],

    /* live preview data */
    [
      "POST",
      "resolve",
      "viewer",
      async ({ req }) => {
        const b = await body<{ nodes: PageContent["nodes"]; entry?: { collection: string; id: string } }>(req);
        const entry = b.entry ? await directReader(true).findEntryById(b.entry.collection, b.entry.id) : null;
        return resolveProps(b.nodes ?? [], components, { draft: true, entry });
      },
    ],

    /* inboxes (code collections with admin: "inbox") */
    ["GET", "inbox", "viewer", () => inbox.listInboxes()],
    [
      "GET",
      "inbox/:slug",
      "viewer",
      ({ parts, url }) =>
        inbox.listInboxEntries(parts[1], {
          q: url.searchParams.get("q") ?? undefined,
          limit: Number(url.searchParams.get("limit")) || undefined,
          offset: Number(url.searchParams.get("offset")) || undefined,
        }),
    ],
    ["POST", "inbox/:slug/:id/read", "viewer", ({ parts }) => inbox.setRead(parts[1], parts[2], true)],
    ["POST", "inbox/:slug/:id/unread", "viewer", ({ parts }) => inbox.setRead(parts[1], parts[2], false)],
    ["DELETE", "inbox/:slug/:id", "editor", ({ parts }) => inbox.deleteInboxEntry(parts[1], parts[2])],

    /* media */
    ["GET", "media", "viewer", ({ url }) => media.listMedia({ q: url.searchParams.get("q") ?? undefined })],
    // Step 1 of an upload: says whether to post the file here or put it straight into Blob storage.
    ["POST", "media/uploads", "editor", async ({ req }) => media.planUpload(await body(req))],
    [
      "POST",
      "media",
      "editor",
      async ({ req }) => {
        if (isJson(req)) return media.completeUpload(await body(req));
        const form = await req.formData();
        const file = form.get("file");
        if (!(file instanceof File)) throw new HttpError(400, "No file uploaded");
        return media.uploadMedia(file, {
          width: Number(form.get("width")) || undefined,
          height: Number(form.get("height")) || undefined,
          alt: String(form.get("alt") ?? ""),
        });
      },
    ],
    ["PATCH", "media/:id", "editor", async ({ req, parts }) => media.updateMedia(parts[1], await body(req))],
    [
      "POST",
      "media/:id/file",
      "editor",
      async ({ req, parts }) => {
        if (isJson(req)) return media.completeUpload(await body(req), parts[1]);
        const form = await req.formData();
        const file = form.get("file");
        if (!(file instanceof File)) throw new HttpError(400, "No file uploaded");
        return media.replaceMediaFile(parts[1], file, {
          width: Number(form.get("width")) || undefined,
          height: Number(form.get("height")) || undefined,
        });
      },
    ],
    [
      "DELETE",
      "media/:id",
      "editor",
      async ({ parts }) => {
        await media.deleteMedia(parts[1]);
        return { ok: true };
      },
    ],
    [
      "GET",
      "media/file/:id/:name",
      "public",
      async ({ parts }) => {
        const file = await media.readMediaFile(parts[2]);
        // On Blob storage the file has its own URL; this route only serves links stored before that.
        if ("redirect" in file) {
          return new Response(null, { status: 307, headers: { location: file.redirect, "cache-control": "public, max-age=3600" } });
        }
        const { media: m, body: data } = file;
        return new Response(new Uint8Array(data), {
          headers: {
            "content-type": m.mime,
            "content-length": String(data.length),
            "cache-control": "public, max-age=31536000, immutable",
            // Uploaded SVGs must never run scripts on our origin.
            "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
            "x-content-type-options": "nosniff",
          },
        });
      },
    ],
  ];

  function match(method: string, parts: string[]) {
    for (const [m, pattern, role, fn] of routes) {
      if (m !== method) continue;
      const p = pattern.split("/");
      if (p.length !== parts.length) continue;
      if (p.every((seg, i) => seg.startsWith(":") || seg === parts[i])) return { role, fn };
    }
    return null;
  }

  async function handle(req: Request): Promise<Response> {
    try {
      await ensureMigrated();
      await onReady();
      const url = new URL(req.url);
      const parts = url.pathname.replace(/^.*?\/api\/cms\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
      const route = match(req.method, parts);
      if (!route) throw new HttpError(404, "Not found");
      if (req.method !== "GET" && req.headers.get("x-ded-cms") !== "1") {
        throw new HttpError(403, "Missing x-ded-cms header");
      }
      const user = await auth.userForSession(cookieValue(req, SESSION_COOKIE));
      if (route.role !== "public") need(user, route.role);
      const result = await route.fn({ req, user, parts, url });
      return result instanceof Response ? result : json(result);
    } catch (err) {
      if (err instanceof HttpError) {
        return json({ error: err.message, details: err.details }, { status: err.status });
      }
      console.error("ded-cms:", err);
      return json({ error: "Something went wrong" }, { status: 500 });
    }
  }

  return { GET: handle, POST: handle, PATCH: handle, PUT: handle, DELETE: handle };
}
