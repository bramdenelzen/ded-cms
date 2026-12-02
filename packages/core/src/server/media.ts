import { randomUUID } from "node:crypto";
import { sql } from "./db";
import { HttpError } from "./auth";
import type { ImageValue } from "../shared/fields";
import { flush, mediaChanged } from "./tags";
import { mediaStorage } from "./storage";

export interface MediaRecord {
  id: string;
  filename: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  alt: string;
  url: string;
  /** Goes up each time the file is replaced. Part of the URL. */
  version: number;
  createdAt: string;
}

export const MAX_BYTES = 20 * 1024 * 1024;
const ALLOWED = /^(image\/(png|jpeg|gif|webp|avif|svg\+xml)|application\/pdf|video\/mp4)$/;
const UUID = /^[0-9a-f-]{36}$/i;

/**
 * Files on local disk are served by the CMS with a one-year immutable cache header, and Next.js image
 * optimization keys its resized copies on the URL. So a replaced file needs a new URL: from version 2
 * on the name segment starts with the version. The server reads only the id, so old URLs still resolve.
 * Files on Vercel Blob are served from their own URL (`file_url`), which also changes per version.
 */
export function mediaUrl(id: string, filename: string, version = 1) {
  return `/api/cms/media/file/${id}/${version > 1 ? `v${version}-` : ""}${encodeURIComponent(filename)}`;
}

function rowToMedia(r: any): MediaRecord {
  return {
    id: r.id,
    filename: r.filename,
    mime: r.mime,
    size: r.size,
    width: r.width,
    height: r.height,
    alt: r.alt,
    url: r.file_url ?? mediaUrl(r.id, r.filename, r.version ?? 1),
    version: r.version ?? 1,
    createdAt: r.created_at?.toISOString?.() ?? r.created_at,
  };
}

export function toImageValue(m: MediaRecord): ImageValue {
  return { id: m.id, url: m.url, alt: m.alt, width: m.width, height: m.height };
}

export async function listMedia(opts: { q?: string; limit?: number } = {}): Promise<MediaRecord[]> {
  const q = opts.q?.trim();
  const rows = await sql()`
    select * from cms_media
    ${q ? sql()`where filename ilike ${"%" + q + "%"} or alt ilike ${"%" + q + "%"}` : sql()``}
    order by created_at desc limit ${opts.limit ?? 200}`;
  return rows.map(rowToMedia);
}

async function getRow(id: string) {
  if (!UUID.test(id)) throw new HttpError(404, "File not found");
  const [row] = await sql()`select * from cms_media where id = ${id}`;
  if (!row) throw new HttpError(404, "File not found");
  return row;
}

export async function getMedia(id: string): Promise<MediaRecord> {
  return rowToMedia(await getRow(id));
}

/** Checks a file's size and type, and returns a safe file name. */
function checkFile(file: { name: string; type: string; size: number }) {
  if (file.size > MAX_BYTES) throw new HttpError(413, "Files can be at most 20 MB");
  if (!ALLOWED.test(file.type)) throw new HttpError(415, `File type ${file.type || "unknown"} is not allowed`);
  return cleanName(file.name);
}

function cleanName(name: string) {
  return (name || "file").replace(/[^\w.\-]+/g, "_").slice(-120);
}

/** The key a legacy row (before storage keys) uses: local files are named by id. */
const keyOf = (row: any): string => row.storage_key ?? row.id;

export async function uploadMedia(file: File, meta: { width?: number; height?: number; alt?: string }): Promise<MediaRecord> {
  const filename = checkFile(file);
  const storage = mediaStorage();
  const id = randomUUID();
  const key = storage.keyFor(id, filename, 1);
  // Write first: a failed write leaves no row pointing at a missing file.
  const { url } = await storage.write(key, file);
  const [row] = await sql()`
    insert into cms_media (id, filename, mime, size, width, height, alt, storage_key, file_url)
    values (${id}, ${filename}, ${file.type}, ${file.size}, ${meta.width ?? null}, ${meta.height ?? null}, ${meta.alt ?? ""}, ${key}, ${url})
    returning *`;
  return rowToMedia(row);
}

export async function updateMedia(id: string, patch: { alt?: string }): Promise<MediaRecord> {
  await getMedia(id);
  if (typeof patch.alt === "string") {
    await sql()`update cms_media set alt = ${patch.alt} where id = ${id}`;
    flush(mediaChanged(id));
  }
  return getMedia(id);
}

/**
 * Swap the file behind a media item, keeping its id and alt text, so every page and entry that
 * shows it gets the new file. The URL changes (see `mediaUrl`).
 */
export async function replaceMediaFile(id: string, file: File, meta: { width?: number; height?: number }): Promise<MediaRecord> {
  const old = await getRow(id);
  const filename = checkFile(file);
  const storage = mediaStorage();
  const key = storage.keyFor(id, filename, (old.version ?? 1) + 1);
  // Write first: if this fails, the record still points at the old file, which is untouched.
  const { url } = await storage.write(key, file);
  return finishReplace(old, { key, url, filename, mime: file.type, size: file.size, ...meta });
}

async function finishReplace(
  old: any,
  f: { key: string; url: string | null; filename: string; mime: string; size: number; width?: number; height?: number },
) {
  await sql()`
    update cms_media set filename = ${f.filename}, mime = ${f.mime}, size = ${f.size},
      width = ${f.width ?? null}, height = ${f.height ?? null}, version = version + 1,
      storage_key = ${f.key}, file_url = ${f.url}
    where id = ${old.id}`;
  flush(mediaChanged(old.id));
  if (keyOf(old) !== f.key) await mediaStorage().remove(keyOf(old));
  return getMedia(old.id);
}

export async function deleteMedia(id: string) {
  const row = await getRow(id);
  await sql()`delete from cms_media where id = ${id}`;
  flush(mediaChanged(id));
  await mediaStorage().remove(keyOf(row));
}

/** A file served by the CMS route: its bytes, or (on Blob) where it lives now. */
export async function readMediaFile(id: string): Promise<{ media: MediaRecord; body: Buffer } | { media: MediaRecord; redirect: string }> {
  const row = await getRow(id);
  const media = rowToMedia(row);
  if (row.file_url) return { media, redirect: row.file_url };
  const body = await mediaStorage()
    .read(keyOf(row))
    .catch(() => {
      throw new HttpError(404, "File missing on disk");
    });
  return { media, body };
}

/* ---------- uploads straight from the browser (Vercel Blob) ---------- */

export type UploadPlan = { mode: "form" } | { mode: "direct"; pathname: string; token: string };

/**
 * Step 1 of an upload. With local storage the browser posts the file to the CMS as a form. With
 * Blob it gets a token for one path and puts the file there itself, then calls `completeUpload`.
 */
export async function planUpload(input: { filename?: unknown; mime?: unknown; size?: unknown; replaceId?: unknown }): Promise<UploadPlan> {
  const file = { name: String(input.filename ?? ""), type: String(input.mime ?? ""), size: Number(input.size) || 0 };
  const filename = checkFile(file);
  const storage = mediaStorage();
  if (!storage.clientToken) return { mode: "form" };
  let id: string = randomUUID();
  let version = 1;
  if (input.replaceId != null) {
    const old = await getRow(String(input.replaceId));
    id = old.id;
    version = (old.version ?? 1) + 1;
  }
  const pathname = storage.keyFor(id, filename, version);
  const token = await storage.clientToken(pathname, { contentType: file.type, maxBytes: MAX_BYTES });
  return { mode: "direct", pathname, token };
}

const DIRECT_PATH = /^media\/([0-9a-f-]{36})\/(?:v(\d+)-)?([\w.\-]+)$/i;

/**
 * Step 2 of a direct upload: record the file the browser stored at `pathname`. The file is checked
 * in storage (it must exist, and its size and type must be allowed), so the browser can't record a
 * file it didn't upload or one the token wouldn't allow.
 */
export async function completeUpload(
  input: { pathname?: unknown; width?: unknown; height?: unknown; alt?: unknown },
  replaceId?: string,
): Promise<MediaRecord> {
  const storage = mediaStorage();
  if (!storage.stat) throw new HttpError(400, "Direct uploads need Blob storage");
  const pathname = String(input.pathname ?? "");
  const m = DIRECT_PATH.exec(pathname);
  if (!m || storage.keyFor(m[1], m[3], Number(m[2] ?? 1)) !== pathname) throw new HttpError(400, "Invalid upload path");
  const [, id, , filename] = m;
  const stored = await storage.stat(pathname);
  if (!stored) throw new HttpError(400, "The upload did not arrive");
  const mime = stored.contentType.split(";")[0].trim();
  try {
    checkFile({ name: filename, type: mime, size: stored.size });
  } catch (e) {
    await storage.remove(pathname);
    throw e;
  }
  const width = Number(input.width) || undefined;
  const height = Number(input.height) || undefined;
  if (replaceId !== undefined) {
    if (replaceId.toLowerCase() !== id.toLowerCase()) throw new HttpError(400, "Upload path belongs to another file");
    const old = await getRow(replaceId);
    if (keyOf(old) === pathname) return rowToMedia(old);
    return finishReplace(old, { key: pathname, url: stored.url, filename, mime, size: stored.size, width, height });
  }
  const [row] = await sql()`
    insert into cms_media (id, filename, mime, size, width, height, alt, storage_key, file_url)
    values (${id}, ${filename}, ${mime}, ${stored.size}, ${width ?? null}, ${height ?? null}, ${String(input.alt ?? "")}, ${pathname}, ${stored.url})
    on conflict (id) do nothing
    returning *`;
  if (!row) throw new HttpError(409, "This upload was already recorded");
  return rowToMedia(row);
}
