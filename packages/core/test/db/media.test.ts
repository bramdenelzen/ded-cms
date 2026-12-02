import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as media from "../../src/server/media";

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "ded-media-"));
  process.env.MEDIA_DIR = dir;
});
beforeEach(async () => {
  for (const f of await readdir(dir)) await rm(path.join(dir, f));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
  delete process.env.MEDIA_DIR;
});

const png = (name = "photo.png", bytes = 16) => new File([new Uint8Array(bytes).fill(7)], name, { type: "image/png" });

describe("media", () => {
  it("stores the file on disk and the metadata in the database", async () => {
    const m = await media.uploadMedia(png(), { width: 640, height: 480, alt: "A photo" });
    expect(m).toMatchObject({ filename: "photo.png", mime: "image/png", size: 16, width: 640, height: 480, alt: "A photo" });
    expect(m.url).toBe(`/api/cms/media/file/${m.id}/photo.png`);
    expect(await readdir(dir)).toEqual([m.id]);
    const file = await media.readMediaFile(m.id);
    if (!("body" in file)) throw new Error("expected a local file");
    const { media: read, body } = file;
    expect(read.id).toBe(m.id);
    expect([...body]).toEqual(new Array(16).fill(7));
  });

  it("cleans file names", async () => {
    const m = await media.uploadMedia(png("../../etc/pass wd<>.png"), {});
    expect(m.filename).toBe(".._.._etc_pass_wd_.png");
    expect(m.filename).not.toContain("/");
    const long = await media.uploadMedia(png("a".repeat(300) + ".png"), {});
    expect(long.filename).toHaveLength(120);
    expect(long.filename.endsWith(".png")).toBe(true);
    // The file on disk is named by id, never by the uploaded name.
    expect((await readdir(dir)).sort()).toEqual([m.id, long.id].sort());
  });

  it("encodes the file name in the URL", () => {
    expect(media.mediaUrl("id", "a b#.png")).toBe("/api/cms/media/file/id/a%20b%23.png");
  });

  it.each(["text/html", "application/javascript", "image/x-icon", ""])("refuses %j files", async (type) => {
    await expect(media.uploadMedia(new File(["x"], "x", { type }), {})).rejects.toMatchObject({ status: 415 });
  });

  it.each(["image/jpeg", "image/gif", "image/webp", "image/avif", "image/svg+xml", "application/pdf", "video/mp4"])("accepts %s", async (type) => {
    await expect(media.uploadMedia(new File(["x"], "x", { type }), {})).resolves.toMatchObject({ mime: type });
  });

  it("refuses files over 20 MB", async () => {
    const big = new File([new Uint8Array(20 * 1024 * 1024 + 1)], "big.png", { type: "image/png" });
    await expect(media.uploadMedia(big, {})).rejects.toMatchObject({ status: 413 });
  });

  it("lists newest first and searches name and alt", async () => {
    await media.uploadMedia(png("cat.png"), { alt: "A cat" });
    await media.uploadMedia(png("dog.png"), { alt: "Good boy" });
    expect((await media.listMedia()).map((m) => m.filename)).toEqual(["dog.png", "cat.png"]);
    expect((await media.listMedia({ q: "boy" })).map((m) => m.filename)).toEqual(["dog.png"]);
    expect((await media.listMedia({ q: "CAT" })).map((m) => m.filename)).toEqual(["cat.png"]);
    expect(await media.listMedia({ limit: 1 })).toHaveLength(1);
  });

  it("updates alt text", async () => {
    const m = await media.uploadMedia(png(), {});
    expect((await media.updateMedia(m.id, { alt: "New" })).alt).toBe("New");
    expect((await media.updateMedia(m.id, {})).alt).toBe("New");
  });

  it("deletes the row and the file", async () => {
    const m = await media.uploadMedia(png(), {});
    await media.deleteMedia(m.id);
    expect(await readdir(dir)).toEqual([]);
    await expect(media.getMedia(m.id)).rejects.toMatchObject({ status: 404 });
  });

  it("404s on bad ids and files missing on disk", async () => {
    await expect(media.getMedia("../etc/passwd")).rejects.toMatchObject({ status: 404 });
    const m = await media.uploadMedia(png(), {});
    await rm(path.join(dir, m.id));
    await expect(media.readMediaFile(m.id)).rejects.toMatchObject({ status: 404, message: "File missing on disk" });
  });

  it("toImageValue keeps what components need", async () => {
    const m = await media.uploadMedia(png(), { width: 1, height: 2, alt: "x" });
    expect(media.toImageValue(m)).toEqual({ id: m.id, url: m.url, alt: "x", width: 1, height: 2 });
  });
});
