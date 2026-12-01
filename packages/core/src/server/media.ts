import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "./db";
import { HttpError } from "./auth";
import type { ImageValue } from "../shared/fields";
import { flush, mediaChanged } from "./tags";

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

const MAX_BYTES = 20 * 1024 * 1024;
const ALLOWED = /^(image\/(png|jpeg|gif|webp|avif|svg\+xml)|application\/pdf|video\/mp4)$/;

function mediaDir() {
  return path.resolve(process.env.MEDIA_DIR || "./uploads");
}

/**
 * Files are served with a one-year immutable cache header, and Next.js image optimization keys its
 * resized copies on the URL. So a replaced file needs a new URL: from version 2 on the name segment
 * starts with the version. The server reads only the id, so old URLs still resolve.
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
    url: mediaUrl(r.id, r.filename, r.version ?? 1),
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

export async function getMedia(id: string): Promise<MediaRecord> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "File not found");
  const [row] = await sql()`select * from cms_media where id = ${id}`;
  if (!row) throw new HttpError(404, "File not found");
  return rowToMedia(row);
}

function checkFile(file: File) {
  if (file.size > MAX_BYTES) throw new HttpError(413, "Files can be at most 20 MB");
  if (!ALLOWED.test(file.type)) throw new HttpError(415, `File type ${file.type || "unknown"} is not allowed`);
  return (file.name || "file").replace(/[^\w.\-]+/g, "_").slice(-120);
}

export async function uploadMedia(file: File, meta: { width?: number; height?: number; alt?: string }): Promise<MediaRecord> {
  const filename = checkFile(file);
  const [row] = await sql()`
    insert into cms_media (filename, mime, size, width, height, alt)
    values (${filename}, ${file.type}, ${file.size}, ${meta.width ?? null}, ${meta.height ?? null}, ${meta.alt ?? ""})
    returning *`;
  await mkdir(mediaDir(), { recursive: true });
  await writeFile(path.join(mediaDir(), row.id), Buffer.from(await file.arrayBuffer()));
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
  await getMedia(id);
  const filename = checkFile(file);
  await mkdir(mediaDir(), { recursive: true });
  // Write first: if this fails, the record still points at the old file, which is untouched.
  const tmp = path.join(mediaDir(), `${id}.upload`);
  await writeFile(tmp, Buffer.from(await file.arrayBuffer()));
  await rename(tmp, path.join(mediaDir(), id));
  await sql()`
    update cms_media set filename = ${filename}, mime = ${file.type}, size = ${file.size},
      width = ${meta.width ?? null}, height = ${meta.height ?? null}, version = version + 1
    where id = ${id}`;
  flush(mediaChanged(id));
  return getMedia(id);
}

export async function deleteMedia(id: string) {
  await getMedia(id);
  await sql()`delete from cms_media where id = ${id}`;
  flush(mediaChanged(id));
  await unlink(path.join(mediaDir(), id)).catch(() => {});
}

export async function readMediaFile(id: string): Promise<{ media: MediaRecord; body: Buffer }> {
  const media = await getMedia(id);
  const body = await readFile(path.join(mediaDir(), media.id)).catch(() => {
    throw new HttpError(404, "File missing on disk");
  });
  return { media, body };
}
