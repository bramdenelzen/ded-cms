import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "./db";
import { HttpError } from "./auth";
import type { ImageValue } from "../shared/fields";

export interface MediaRecord {
  id: string;
  filename: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  alt: string;
  url: string;
  createdAt: string;
}

const MAX_BYTES = 20 * 1024 * 1024;
const ALLOWED = /^(image\/(png|jpeg|gif|webp|avif|svg\+xml)|application\/pdf|video\/mp4)$/;

function mediaDir() {
  return path.resolve(process.env.MEDIA_DIR || "./uploads");
}

export function mediaUrl(id: string, filename: string) {
  return `/api/cms/media/file/${id}/${encodeURIComponent(filename)}`;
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
    url: mediaUrl(r.id, r.filename),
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

export async function uploadMedia(file: File, meta: { width?: number; height?: number; alt?: string }): Promise<MediaRecord> {
  if (file.size > MAX_BYTES) throw new HttpError(413, "Files can be at most 20 MB");
  if (!ALLOWED.test(file.type)) throw new HttpError(415, `File type ${file.type || "unknown"} is not allowed`);
  const filename = (file.name || "file").replace(/[^\w.\-]+/g, "_").slice(-120);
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
  if (patch.alt !== undefined) await sql()`update cms_media set alt = ${patch.alt} where id = ${id}`;
  return getMedia(id);
}

export async function deleteMedia(id: string) {
  await getMedia(id);
  await sql()`delete from cms_media where id = ${id}`;
  await unlink(path.join(mediaDir(), id)).catch(() => {});
}

export async function readMediaFile(id: string): Promise<{ media: MediaRecord; body: Buffer }> {
  const media = await getMedia(id);
  const body = await readFile(path.join(mediaDir(), media.id)).catch(() => {
    throw new HttpError(404, "File missing on disk");
  });
  return { media, body };
}
