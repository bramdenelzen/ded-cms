import type { CollectionField, Entry, ImageValue } from "../shared/fields";
import type { MediaRecord } from "./media";

/**
 * Images are stored where they are used (a page prop, a list item, an entry field, a page's search
 * image) as a copy of the media item at the time it was picked. On the site and in the preview they
 * are read live from the media library instead, so editing the alt text or replacing the file in the
 * library shows everywhere the image is used. A deleted media item shows as no image.
 *
 * Alt text: a placement can set its own (`customAlt`), because the right alt text depends on where the
 * image is used. Otherwise the library's alt text is used. Images stored before `customAlt` existed
 * keep their own alt text only while the library has none.
 */
export type GetMedia = (id: string) => Promise<MediaRecord | null>;

const UUID = /^[0-9a-f-]{36}$/i;

export async function liveImage(value: unknown, getMedia: GetMedia): Promise<ImageValue | null> {
  if (!value || typeof value !== "object") return null;
  const stored = value as Partial<ImageValue>;
  // Not from the media library (no id): nothing to look up, use it as stored.
  if (typeof stored.id !== "string" || !UUID.test(stored.id)) return typeof stored.url === "string" ? (value as ImageValue) : null;
  const m = await getMedia(stored.id);
  if (!m) return null;
  const own = typeof stored.alt === "string" ? stored.alt : "";
  return {
    id: m.id,
    url: m.url,
    alt: stored.customAlt ? own : m.alt || own,
    width: m.width,
    height: m.height,
    // Kept so reading a live value again gives the same result.
    ...(stored.customAlt ? { customAlt: true } : {}),
  };
}

/** The entry with every image field read live. Other fields are untouched. */
export async function liveEntryData<T extends Record<string, unknown> | null | undefined>(
  data: T,
  fields: CollectionField[] | undefined,
  getMedia: GetMedia,
): Promise<T> {
  if (!data || !fields) return data;
  const images = fields.filter((f) => f.type === "image" && data[f.key] != null);
  if (!images.length) return data;
  const out: Record<string, unknown> = { ...data };
  await Promise.all(
    images.map(async (f) => {
      out[f.key] = await liveImage(data[f.key], getMedia);
    }),
  );
  return out as T;
}

export async function liveEntries(entries: Entry[], fields: CollectionField[] | undefined, getMedia: GetMedia): Promise<Entry[]> {
  if (!fields?.some((f) => f.type === "image")) return entries;
  return Promise.all(entries.map(async (e) => ({ ...e, data: await liveEntryData(e.data, fields, getMedia) })));
}
