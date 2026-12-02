import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHandler } from "../../src/server/handler";
import * as media from "../../src/server/media";
import { blobStorage, localStorage, mediaStorage, setMediaStorage, type MediaStorage } from "../../src/server/storage";
import { login } from "../helpers/fixtures";

/** In-memory stand-in for Vercel Blob: same keys and behaviour, no network. */
function fakeBlob() {
  const files = new Map<string, { size: number; contentType: string }>();
  const tokens: { key: string; contentType: string; maxBytes: number }[] = [];
  const real = blobStorage();
  const storage: MediaStorage = {
    kind: "blob",
    keyFor: real.keyFor,
    async write(key, file) {
      files.set(key, { size: file.size, contentType: file.type });
      return { url: `https://store.public.blob.vercel-storage.com/${key}` };
    },
    read: real.read,
    async remove(key) {
      files.delete(key);
    },
    async clientToken(key, limits) {
      tokens.push({ key, ...limits });
      return `token-for:${key}`;
    },
    async stat(key) {
      const f = files.get(key);
      return f ? { ...f, url: `https://store.public.blob.vercel-storage.com/${key}` } : null;
    },
  };
  /** What the browser does with a token: put the file at the path. */
  const browserPut = (key: string, size: number, contentType: string) => files.set(key, { size, contentType });
  return { storage, files, tokens, browserPut };
}

let blob: ReturnType<typeof fakeBlob>;
beforeEach(() => {
  blob = fakeBlob();
  setMediaStorage(blob.storage);
});
afterEach(() => setMediaStorage(null));

const png = (name = "photo.png") => new File([new Uint8Array(16)], name, { type: "image/png" });

describe("choosing storage", () => {
  const env = { ...process.env };
  afterAll(() => {
    process.env = env;
  });
  it("uses Blob when BLOB_READ_WRITE_TOKEN is set, local disk otherwise, and CMS_MEDIA_STORAGE overrides", () => {
    setMediaStorage(null);
    delete process.env.CMS_MEDIA_STORAGE;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    expect(mediaStorage().kind).toBe("local");
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_x_y";
    expect(mediaStorage().kind).toBe("blob");
    process.env.CMS_MEDIA_STORAGE = "local";
    expect(mediaStorage().kind).toBe("local");
    process.env.CMS_MEDIA_STORAGE = "s3";
    expect(() => mediaStorage()).toThrow(/CMS_MEDIA_STORAGE/);
  });

  it("keys: local by id, Blob by id + version + name", () => {
    expect(localStorage().keyFor("abc", "a.png", 3)).toBe("abc");
    expect(blobStorage().keyFor("abc", "a.png", 1)).toBe("media/abc/a.png");
    expect(blobStorage().keyFor("abc", "a.png", 2)).toBe("media/abc/v2-a.png");
  });
});

describe("media on Blob, written by the server", () => {
  it("stores the file under media/<id>/ and uses the Blob URL", async () => {
    const m = await media.uploadMedia(png(), { alt: "A" });
    expect(m.url).toBe(`https://store.public.blob.vercel-storage.com/media/${m.id}/photo.png`);
    expect([...blob.files.keys()]).toEqual([`media/${m.id}/photo.png`]);
    // The CMS route still answers for links stored before, by redirecting.
    expect(await media.readMediaFile(m.id)).toMatchObject({ redirect: m.url });
  });

  it("replacing writes a new key, removes the old file and changes the URL", async () => {
    const m = await media.uploadMedia(png(), {});
    const r = await media.replaceMediaFile(m.id, png("new.png"), {});
    expect(r.version).toBe(2);
    expect(r.url).toBe(`https://store.public.blob.vercel-storage.com/media/${m.id}/v2-new.png`);
    expect([...blob.files.keys()]).toEqual([`media/${m.id}/v2-new.png`]);
  });

  it("deleting removes the file", async () => {
    const m = await media.uploadMedia(png(), {});
    await media.deleteMedia(m.id);
    expect(blob.files.size).toBe(0);
  });
});

describe("direct uploads from the browser", () => {
  it("local storage asks for a form post", async () => {
    setMediaStorage(localStorage());
    expect(await media.planUpload({ filename: "a.png", mime: "image/png", size: 10 })).toEqual({ mode: "form" });
  });

  it("checks type and size before handing out a token", async () => {
    await expect(media.planUpload({ filename: "a.html", mime: "text/html", size: 10 })).rejects.toMatchObject({ status: 415 });
    await expect(media.planUpload({ filename: "a.png", mime: "image/png", size: media.MAX_BYTES + 1 })).rejects.toMatchObject({ status: 413 });
    expect(blob.tokens).toEqual([]);
  });

  it("a token covers one cleaned path, the file's type and the size limit", async () => {
    const plan = await media.planUpload({ filename: "my photo!.png", mime: "image/png", size: 10 });
    if (plan.mode !== "direct") throw new Error("expected direct");
    expect(plan.pathname).toMatch(/^media\/[0-9a-f-]{36}\/my_photo_.png$/);
    expect(blob.tokens).toEqual([{ key: plan.pathname, contentType: "image/png", maxBytes: media.MAX_BYTES }]);
  });

  it("records an uploaded file with the size and type storage reports", async () => {
    const plan = await media.planUpload({ filename: "a.png", mime: "image/png", size: 10 });
    if (plan.mode !== "direct") throw new Error("expected direct");
    blob.browserPut(plan.pathname, 1234, "image/png");
    const m = await media.completeUpload({ pathname: plan.pathname, width: 4, height: 3, alt: "Hi" });
    expect(m).toMatchObject({ filename: "a.png", mime: "image/png", size: 1234, width: 4, height: 3, alt: "Hi", version: 1 });
    expect(plan.pathname).toBe(`media/${m.id}/a.png`);
    // Recording it twice doesn't make a second item.
    await expect(media.completeUpload({ pathname: plan.pathname })).rejects.toMatchObject({ status: 409 });
  });

  it("refuses paths it didn't hand out, missing files, and disallowed files (which it deletes)", async () => {
    await expect(media.completeUpload({ pathname: "other/x.png" })).rejects.toMatchObject({ status: 400 });
    await expect(media.completeUpload({ pathname: "media/../../x.png" })).rejects.toMatchObject({ status: 400 });
    const id = "11111111-1111-1111-1111-111111111111";
    await expect(media.completeUpload({ pathname: `media/${id}/a.png` })).rejects.toMatchObject({ status: 400, message: "The upload did not arrive" });
    blob.browserPut(`media/${id}/a.png`, 10, "text/html");
    await expect(media.completeUpload({ pathname: `media/${id}/a.png` })).rejects.toMatchObject({ status: 415 });
    expect(blob.files.size).toBe(0);
  });

  it("replaces a file through a direct upload", async () => {
    const m = await media.uploadMedia(png(), { alt: "Keep" });
    const plan = await media.planUpload({ filename: "b.webp", mime: "image/webp", size: 10, replaceId: m.id });
    if (plan.mode !== "direct") throw new Error("expected direct");
    expect(plan.pathname).toBe(`media/${m.id}/v2-b.webp`);
    blob.browserPut(plan.pathname, 99, "image/webp");
    // A replace must target the item the path belongs to.
    const other = await media.uploadMedia(png("o.png"), {});
    await expect(media.completeUpload({ pathname: plan.pathname }, other.id)).rejects.toMatchObject({ status: 400 });
    const r = await media.completeUpload({ pathname: plan.pathname, width: 5 }, m.id);
    expect(r).toMatchObject({ id: m.id, alt: "Keep", mime: "image/webp", size: 99, width: 5, version: 2 });
    expect(r.url).toContain(plan.pathname);
    expect(blob.files.has(`media/${m.id}/photo.png`)).toBe(false);
  });
});

describe("media API on Blob", () => {
  const h = createHandler({ components: [], collections: [] }, async () => {});
  const call = (method: "GET" | "POST", p: string, cookie: string, body?: unknown) =>
    h[method](
      new Request(`http://localhost:3000/api/cms/${p}`, {
        method,
        headers: { cookie, "x-ded-cms": "1", ...(body !== undefined ? { "content-type": "application/json" } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      }),
    );

  it("plans, records and redirects old file links to Blob", async () => {
    const { cookie } = await login("editor");
    const plan = await (await call("POST", "media/uploads", cookie, { filename: "a.png", mime: "image/png", size: 10 })).json();
    expect(plan).toMatchObject({ mode: "direct", token: `token-for:${plan.pathname}` });
    blob.browserPut(plan.pathname, 10, "image/png");
    const m = await (await call("POST", "media", cookie, { pathname: plan.pathname, alt: "x" })).json();
    expect(m.url).toBe(`https://store.public.blob.vercel-storage.com/${plan.pathname}`);
    const old = await call("GET", `media/file/${m.id}/a.png`, "");
    expect(old.status).toBe(307);
    expect(old.headers.get("location")).toBe(m.url);
  });

  it("viewers can't get upload tokens", async () => {
    const { cookie } = await login("viewer");
    expect((await call("POST", "media/uploads", cookie, { filename: "a.png", mime: "image/png", size: 10 })).status).toBe(403);
  });
});
