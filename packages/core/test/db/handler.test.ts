import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHandler } from "../../src/server/handler";
import { defineCollection, defineComponent } from "../../src/shared/config";
import { f } from "../../src/shared/fields";
import * as cols from "../../src/server/collections";
import { login } from "../helpers/fixtures";

const config = {
  components: [defineComponent({ name: "post-list", fields: { posts: f.collectionQuery() }, render: () => null })],
  collections: [defineCollection({ slug: "leads", name: "Leads", admin: "inbox", fields: { name: { type: "text" } } })],
};
const onReady = vi.fn(async () => {
  await cols.syncCodeCollections(config.collections);
});
const h = createHandler(config, onReady);

type Opts = { body?: unknown; cookie?: string; csrf?: boolean; raw?: BodyInit; origin?: string };
async function call(method: string, p: string, o: Opts = {}) {
  const headers: Record<string, string> = {};
  if (o.cookie) headers.cookie = o.cookie;
  if (o.csrf !== false && method !== "GET") headers["x-ded-cms"] = "1";
  if (o.body !== undefined) headers["content-type"] = "application/json";
  const req = new Request(`${o.origin ?? "http://localhost:3000"}/api/cms/${p}`, {
    method,
    headers,
    body: o.raw ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined),
  });
  const handler = h[method as keyof typeof h];
  const res = await handler(req);
  const text = await res.clone().text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { res, status: res.status, json };
}

let mediaDir: string;
beforeAll(async () => {
  mediaDir = await mkdtemp(path.join(tmpdir(), "ded-handler-"));
  process.env.MEDIA_DIR = mediaDir;
});
afterAll(async () => {
  await rm(mediaDir, { recursive: true, force: true });
  delete process.env.MEDIA_DIR;
});

describe("routing and protection", () => {
  it("answers JSON with no-store and calls onReady", async () => {
    const { res, status, json } = await call("GET", "auth/me");
    expect(status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(json).toEqual({ user: null, needsSetup: true });
    expect(onReady).toHaveBeenCalled();
  });

  it("404s unknown routes and wrong methods", async () => {
    expect((await call("GET", "nope")).status).toBe(404);
    expect((await call("PUT", "pages")).status).toBe(404);
    expect((await call("GET", "pages/a/b/c")).status).toBe(404);
  });

  it("requires the CSRF header on every non-GET request, before auth", async () => {
    const { cookie } = await login("admin");
    const r = await call("POST", "pages", { cookie, csrf: false, body: { path: "/x", title: "X" } });
    expect(r).toMatchObject({ status: 403, json: { error: "Missing x-ded-cms header" } });
    expect((await call("POST", "auth/login", { csrf: false, body: {} })).status).toBe(403);
  });

  it("401 without a session, 403 below the needed role", async () => {
    expect((await call("GET", "pages")).status).toBe(401);
    const viewer = await login("viewer");
    expect((await call("GET", "pages", { cookie: viewer.cookie })).status).toBe(200);
    expect((await call("POST", "pages", { cookie: viewer.cookie, body: { path: "/x", title: "X" } })).status).toBe(403);
    const editor = await login("editor");
    expect((await call("POST", "pages", { cookie: editor.cookie, body: { path: "/x", title: "X" } })).status).toBe(200);
    expect((await call("GET", "users", { cookie: editor.cookie })).status).toBe(403);
  });

  it.each([
    ["GET", "users", "admin"],
    ["POST", "users", "admin"],
    ["GET", "collections", "viewer"],
    ["POST", "collections", "editor"],
    ["DELETE", "collections/x/fields/y", "editor"],
    ["POST", "entries/x/publish", "editor"],
    ["POST", "resolve", "viewer"],
    ["GET", "inbox", "viewer"],
    ["DELETE", "inbox/leads/x", "editor"],
    ["POST", "media", "editor"],
    ["POST", "media/x/file", "editor"],
    ["POST", "cache/clear", "admin"],
  ])("%s %s needs at least %s", async (method, p, role) => {
    const roles = ["viewer", "editor", "admin"] as const;
    for (const r of roles.slice(0, roles.indexOf(role as (typeof roles)[number]))) {
      const { cookie } = await login(r, `${r}-${Math.random()}@x.y`);
      expect((await call(method, p, { cookie, body: method === "GET" ? undefined : {} })).status, `${r} on ${method} ${p}`).toBe(403);
    }
  });

  it("400 on invalid JSON", async () => {
    const { cookie } = await login("editor");
    const r = await call("POST", "pages", { cookie, raw: "{not json" });
    expect(r).toMatchObject({ status: 400, json: { error: "Invalid JSON body" } });
  });

  it("returns HttpError details and hides unexpected errors", async () => {
    const { cookie } = await login("editor");
    await call("POST", "collections", { cookie, body: { slug: "posts", name: "Posts" } });
    await call("POST", "collections/posts/entries", { cookie, body: { data: { title: "A" } } });
    const r = await call("DELETE", "collections/posts/fields/title", { cookie });
    expect(r.status).toBe(409);
    expect(r.json.details).toMatchObject({ inUse: true, entries: 1, isTitleField: true });

    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = createHandler(config, async () => {
      throw new Error("connection refused at 10.0.0.5:5432");
    });
    const boom = await broken.GET(new Request("http://localhost/api/cms/pages"));
    expect(boom.status).toBe(500);
    expect(await boom.json()).toEqual({ error: "Something went wrong" });
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it("a malformed entry id is a 404, not a server error", async () => {
    const { cookie } = await login("viewer");
    expect((await call("GET", "entries/not-a-uuid", { cookie })).status).toBe(404);
    expect((await call("POST", "entries/not-a-uuid/publish", { cookie: (await login("editor")).cookie })).status).toBe(404);
    const admin = await login("admin");
    expect((await call("PATCH", "users/not-a-uuid", { cookie: admin.cookie, body: { name: "x" } })).status).toBe(404);
    expect((await call("DELETE", "users/not-a-uuid", { cookie: admin.cookie })).status).toBe(404);
  });

  it("decodes path segments", async () => {
    const { cookie } = await login("viewer");
    const r = await call("GET", "collections/" + encodeURIComponent("we ird"), { cookie });
    expect(r).toMatchObject({ status: 404, json: { error: 'Collection "we ird" not found' } });
  });
});

describe("auth flow", () => {
  it("first-run setup creates an admin once and logs them in", async () => {
    const r = await call("POST", "auth/setup", { body: { email: "Owner@x.y", name: "Owner", password: "longenough" } });
    expect(r.status).toBe(200);
    expect(r.json.user).toMatchObject({ email: "owner@x.y", role: "admin" });
    const cookie = r.res.headers.get("set-cookie")!;
    expect(cookie).toMatch(/^ded_session=[\w-]+; Path=\/; HttpOnly; SameSite=Lax; Expires=/);
    expect(cookie).not.toContain("Secure");
    const me = await call("GET", "auth/me", { cookie: cookie.split(";")[0] });
    expect(me.json).toMatchObject({ user: { email: "owner@x.y" }, needsSetup: false });
    const again = await call("POST", "auth/setup", { body: { email: "evil@x.y", password: "longenough" } });
    expect(again.status).toBe(403);
  });

  it("login sets a Secure cookie on https, logout clears it", async () => {
    await login("editor", "ed@x.y");
    const bad = await call("POST", "auth/login", { body: { email: "ed@x.y", password: "nope" } });
    expect(bad).toMatchObject({ status: 401, json: { error: "Wrong email or password" } });
    expect((await call("POST", "auth/login", { body: {} })).status).toBe(401);
    const ok = await call("POST", "auth/login", { origin: "https://site.test", body: { email: "ED@x.y", password: "password123" } });
    expect(ok.status).toBe(200);
    const setCookie = ok.res.headers.get("set-cookie")!;
    expect(setCookie).toContain("; Secure");
    const cookie = setCookie.split(";")[0];
    expect((await call("GET", "pages", { cookie })).status).toBe(200);
    const out = await call("POST", "auth/logout", { cookie });
    expect(out.res.headers.get("set-cookie")).toMatch(/^ded_session=; .*Expires=Thu, 01 Jan 1970/);
    expect((await call("GET", "pages", { cookie })).status).toBe(401);
  });

  it("reads the session from a cookie header with several cookies", async () => {
    const { cookie } = await login("viewer");
    expect((await call("GET", "pages", { cookie: `theme=dark; ${cookie}; other=1` })).status).toBe(200);
    expect((await call("GET", "pages", { cookie: `x${cookie}` })).status).toBe(401);
  });

  it("admins can't delete themselves; users can change their own name", async () => {
    const { user, cookie } = await login("admin");
    expect((await call("DELETE", `users/${user.id}`, { cookie })).status).toBe(400);
    const v = await login("viewer");
    const me = await call("PATCH", "me", { cookie: v.cookie, body: { name: "New name", role: "admin" } });
    expect(me.json).toMatchObject({ name: "New name", role: "viewer" });
  });

  it("admins manage users", async () => {
    const { cookie } = await login("admin");
    const created = await call("POST", "users", { cookie, body: { email: "new@x.y", password: "longenough", role: "editor" } });
    expect(created.json).toMatchObject({ email: "new@x.y", role: "editor" });
    expect((await call("PATCH", `users/${created.json.id}`, { cookie, body: { role: "viewer" } })).json.role).toBe("viewer");
    expect((await call("GET", "users", { cookie })).json).toHaveLength(2);
    expect((await call("DELETE", `users/${created.json.id}`, { cookie })).json).toEqual({ ok: true });
  });
});

describe("content API", () => {
  it("runs a full collection → entry → page flow", async () => {
    const { cookie } = await login("editor");
    const c = await call("POST", "collections", { cookie, body: { slug: "posts", name: "Posts" } });
    expect(c.json).toMatchObject({ slug: "posts", fields: [{ key: "title" }] });
    expect((await call("PATCH", "collections/posts", { cookie, body: { basePath: "/blog" } })).json.basePath).toBe("/blog");
    expect((await call("POST", "collections/posts/fields", { cookie, body: { key: "body", type: "richText" } })).json.fields).toHaveLength(2);
    expect((await call("PUT", "collections/posts/fields", { cookie, body: { keys: ["body", "title"] } })).json.fields[0].key).toBe("body");
    expect((await call("PATCH", "collections/posts/fields/body", { cookie, body: { label: "Text" } })).json.fields[0].label).toBe("Text");
    expect((await call("GET", "collections/posts/fields/body/usage", { cookie })).json.inUse).toBe(false);

    const e = await call("POST", "collections/posts/entries", { cookie, body: { data: { title: "Hello" } } });
    expect(e.json).toMatchObject({ slug: "hello", status: "draft" });
    expect((await call("PATCH", `entries/${e.json.id}`, { cookie, body: { data: { body: "Hi" } } })).json.status).toBe("draft");
    expect((await call("POST", `entries/${e.json.id}/publish`, { cookie })).json.status).toBe("published");
    expect((await call("GET", `entries/${e.json.id}`, { cookie })).json.collection.slug).toBe("posts");
    expect((await call("GET", "collections/posts/entries?q=hel&limit=5", { cookie })).json.total).toBe(1);

    const t = await call("POST", "collections/posts/template", { cookie });
    expect(t.json.templateForSlug).toBe("posts");
    const page = await call("POST", "pages", { cookie, body: { path: "/", title: "Home" } });
    const draft = { nodes: [{ id: "a", type: "post-list", props: { posts: { collection: "posts" } } }], seo: {} };
    expect((await call("PATCH", `pages/${page.json.id}`, { cookie, body: { draft } })).json.draft).toEqual({ ...draft, v: 0 });
    expect((await call("POST", `pages/${page.json.id}/publish`, { cookie })).json.status).toBe("published");
    expect((await call("POST", `pages/${page.json.id}/revert`, { cookie })).json.status).toBe("published");
    expect((await call("POST", `pages/${page.json.id}/unpublish`, { cookie })).json.status).toBe("draft");
    expect((await call("GET", "pages", { cookie })).json).toHaveLength(2);
    expect((await call("POST", "pages/layout", { cookie })).json.isLayout).toBe(true);

    const resolved = await call("POST", "resolve", { cookie, body: { nodes: draft.nodes } });
    expect(resolved.json.a.posts[0]).toMatchObject({ data: { title: "Hello", body: "Hi" } });

    expect((await call("POST", `entries/${e.json.id}/unpublish`, { cookie })).json.status).toBe("draft");
    expect((await call("DELETE", `entries/${e.json.id}`, { cookie })).json).toEqual({ ok: true });
    expect((await call("DELETE", `pages/${page.json.id}`, { cookie })).json).toEqual({ ok: true });
    expect((await call("DELETE", "collections/posts/fields/body", { cookie })).status).toBe(200);
    expect((await call("DELETE", "collections/posts", { cookie })).json).toEqual({ ok: true });
  });

  it("resolve can preview a template with a draft entry", async () => {
    const { cookie } = await login("editor");
    await call("POST", "collections", { cookie, body: { slug: "posts", name: "Posts" } });
    const e = await call("POST", "collections/posts/entries", { cookie, body: { data: { title: "Draft" } } });
    const nodes = [{ id: "a", type: "post-list", props: { posts: { collection: "posts" } } }];
    const r = await call("POST", "resolve", { cookie, body: { nodes, entry: { collection: "posts", id: e.json.id } } });
    expect(r.json.a.posts.map((p: any) => p.data.title)).toEqual(["Draft"]);
    expect((await call("POST", "resolve", { cookie, body: {} })).json).toEqual({});
  });

  it("globals are read through their own route", async () => {
    const { cookie } = await login("editor");
    await call("POST", "collections", { cookie, body: { slug: "settings", name: "Settings", kind: "global" } });
    const g = await call("GET", "collections/settings/global", { cookie });
    expect(g.json.entry.data).toEqual({});
  });

  it("inbox routes work on code collections", async () => {
    const { cookie } = await login("viewer");
    await call("GET", "auth/me"); // runs onReady -> sync
    const e = await cols.createEntry("leads", { data: { name: "Ann" }, publish: true }, { includeCode: true });
    expect((await call("GET", "inbox", { cookie })).json).toMatchObject([{ slug: "leads", unread: 1 }]);
    expect((await call("GET", "inbox/leads?q=ann&limit=10", { cookie })).json.total).toBe(1);
    expect((await call("POST", `inbox/leads/${e.id}/read`, { cookie })).json).toEqual({ ok: true });
    expect((await call("GET", "inbox", { cookie })).json[0].unread).toBe(0);
    expect((await call("POST", `inbox/leads/${e.id}/unread`, { cookie })).json).toEqual({ ok: true });
    const editor = await login("editor");
    expect((await call("DELETE", `inbox/leads/${e.id}`, { cookie: editor.cookie })).json).toEqual({ ok: true });
  });
});

describe("media API", () => {
  it("uploads with form data and serves files with a sandboxing CSP", async () => {
    const { cookie } = await login("editor");
    const form = new FormData();
    form.set("file", new File(["<svg xmlns='http://www.w3.org/2000/svg'/>"], "logo.svg", { type: "image/svg+xml" }));
    form.set("width", "10");
    form.set("alt", "Logo");
    const up = await call("POST", "media", { cookie, raw: form });
    expect(up.json).toMatchObject({ filename: "logo.svg", width: 10, height: null, alt: "Logo" });

    // Public: no cookie needed.
    const file = await call("GET", up.json.url.replace("/api/cms/", ""));
    expect(file.status).toBe(200);
    expect(file.res.headers.get("content-type")).toBe("image/svg+xml");
    expect(file.res.headers.get("content-security-policy")).toContain("sandbox");
    expect(file.res.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(file.res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(file.res.headers.get("cache-control")).toContain("immutable");
    expect(await file.res.text()).toContain("<svg");

    expect((await call("GET", "media?q=logo", { cookie })).json).toHaveLength(1);
    expect((await call("PATCH", `media/${up.json.id}`, { cookie, body: { alt: "New" } })).json.alt).toBe("New");
    expect((await call("DELETE", `media/${up.json.id}`, { cookie })).json).toEqual({ ok: true });
    expect((await call("GET", up.json.url.replace("/api/cms/", ""))).status).toBe(404);
  });

  it("replaces a file: same id and alt, new URL, new bytes", async () => {
    const { cookie } = await login("editor");
    const form = new FormData();
    form.set("file", new File(["first"], "photo.png", { type: "image/png" }));
    form.set("width", "10");
    form.set("height", "5");
    form.set("alt", "A dog");
    const up = (await call("POST", "media", { cookie, raw: form })).json;
    expect(up).toMatchObject({ version: 1, url: `/api/cms/media/file/${up.id}/photo.png` });

    const swap = new FormData();
    swap.set("file", new File(["second file"], "photo.webp", { type: "image/webp" }));
    swap.set("width", "20");
    swap.set("height", "8");
    const r = (await call("POST", `media/${up.id}/file`, { cookie, raw: swap })).json;
    expect(r).toMatchObject({ id: up.id, alt: "A dog", filename: "photo.webp", mime: "image/webp", width: 20, height: 8, version: 2 });
    expect(r.url).toBe(`/api/cms/media/file/${up.id}/v2-photo.webp`);
    expect(r.url).not.toBe(up.url);
    const file = await call("GET", r.url.replace("/api/cms/", ""));
    expect(file.res.headers.get("content-type")).toBe("image/webp");
    expect(await file.res.text()).toBe("second file");
    // The old URL still answers (the server reads only the id), so nothing breaks mid-deploy.
    expect((await call("GET", up.url.replace("/api/cms/", ""))).status).toBe(200);

    // Same name again still gets a new URL.
    const again = new FormData();
    again.set("file", new File(["third"], "photo.webp", { type: "image/webp" }));
    expect((await call("POST", `media/${up.id}/file`, { cookie, raw: again })).json.url).toBe(`/api/cms/media/file/${up.id}/v3-photo.webp`);
  });

  it("refuses a bad replacement and keeps the old file", async () => {
    const { cookie } = await login("editor");
    const form = new FormData();
    form.set("file", new File(["keep me"], "a.png", { type: "image/png" }));
    const up = (await call("POST", "media", { cookie, raw: form })).json;
    const bad = new FormData();
    bad.set("file", new File(["x"], "a.exe", { type: "application/x-msdownload" }));
    expect((await call("POST", `media/${up.id}/file`, { cookie, raw: bad })).status).toBe(415);
    const none = new FormData();
    none.set("file", "not a file");
    expect((await call("POST", `media/${up.id}/file`, { cookie, raw: none })).status).toBe(400);
    const missing = new FormData();
    missing.set("file", new File(["x"], "a.png", { type: "image/png" }));
    expect((await call("POST", "media/00000000-0000-0000-0000-000000000000/file", { cookie, raw: missing })).status).toBe(404);
    const list = (await call("GET", "media", { cookie })).json;
    expect(list.find((m: { id: string }) => m.id === up.id)).toMatchObject({ version: 1, filename: "a.png" });
    expect(await (await call("GET", up.url.replace("/api/cms/", ""))).res.text()).toBe("keep me");
  });

  it("400 without a file", async () => {
    const { cookie } = await login("editor");
    const form = new FormData();
    form.set("file", "not a file");
    expect((await call("POST", "media", { cookie, raw: form })).json).toEqual({ error: "No file uploaded" });
  });
});

describe("content health API", () => {
  it("is for admins and reports unknown content and applied migrations", async () => {
    const editor = await login("editor");
    expect((await call("GET", "health", { cookie: editor.cookie })).status).toBe(403);
    const { cookie } = await login("admin");
    const page = await call("POST", "pages", { cookie, body: { path: "/", title: "Home" } });
    await call("PATCH", `pages/${page.json.id}`, { cookie, body: { draft: { nodes: [{ id: "a", type: "gone", props: {} }], seo: {} } } });
    const { status, json } = await call("GET", "health", { cookie });
    expect(status).toBe(200);
    expect(json).toMatchObject({ ok: false, unknownComponents: [{ component: "gone", instances: 1 }], applied: [], pendingMigrations: [] });
  });
});
