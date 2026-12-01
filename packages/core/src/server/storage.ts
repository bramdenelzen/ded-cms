import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Where media files live. Two backends:
 *
 * - `local`: files on disk in `MEDIA_DIR` (default `./uploads`), named by media id, served by
 *   `GET /api/cms/media/file/:id/:name`. For Docker and local development.
 * - `blob`: Vercel Blob, used when `BLOB_READ_WRITE_TOKEN` is set. Serverless hosts have no lasting
 *   disk, so files go to Blob and are served from its CDN URL. Browsers upload straight to Blob with
 *   a short-lived client token, because Vercel functions refuse request bodies over 4.5 MB.
 *
 * `CMS_MEDIA_STORAGE=local` or `=blob` overrides the choice.
 */
export interface MediaStorage {
  kind: "local" | "blob";
  /** Storage key for a media item's file. A replaced file gets a new key on Blob (its URL is cached for a year). */
  keyFor(id: string, filename: string, version: number): string;
  /** Write a file from the server. `url` is null when the file is served by the CMS route. */
  write(key: string, file: File): Promise<{ url: string | null }>;
  /** Read a file's bytes (only for files served by the CMS route). */
  read(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
  /** Blob only: a token that lets the browser upload one file to `key`. */
  clientToken?(key: string, limits: { contentType: string; maxBytes: number }): Promise<string>;
  /** Blob only: what is stored at `key`, or null. */
  stat?(key: string): Promise<{ size: number; contentType: string; url: string } | null>;
}

/** Files are immutable per URL (a replaced file gets a new key), so the CDN may keep them for a year. */
const ONE_YEAR = 365 * 24 * 60 * 60;

export function localStorage(): MediaStorage {
  const dir = () => path.resolve(process.env.MEDIA_DIR || "./uploads");
  return {
    kind: "local",
    // The URL carries the version, so the file on disk can keep one name.
    keyFor: (id) => id,
    async write(key, file) {
      await mkdir(dir(), { recursive: true });
      // Write then rename: a failed replace leaves the old file untouched.
      const tmp = path.join(dir(), `${key}.upload`);
      await writeFile(tmp, Buffer.from(await file.arrayBuffer()));
      await rename(tmp, path.join(dir(), key));
      return { url: null };
    },
    read: (key) => readFile(path.join(dir(), key)),
    async remove(key) {
      await unlink(path.join(dir(), key)).catch(() => {});
    },
  };
}

export function blobStorage(): MediaStorage {
  // Imported lazily so local installs never load the Blob SDK.
  const sdk = () => import("@vercel/blob");
  return {
    kind: "blob",
    keyFor: (id, filename, version) => `media/${id}/${version > 1 ? `v${version}-` : ""}${filename}`,
    async write(key, file) {
      const { put } = await sdk();
      const res = await put(key, file, {
        access: "public",
        contentType: file.type,
        addRandomSuffix: false,
        allowOverwrite: true,
        cacheControlMaxAge: ONE_YEAR,
      });
      return { url: res.url };
    },
    async read() {
      throw new Error("ded-cms: Blob files are served from their own URL");
    },
    async remove(key) {
      const { del } = await sdk();
      await del(key).catch(() => {});
    },
    async clientToken(key, { contentType, maxBytes }) {
      const { generateClientTokenFromReadWriteToken } = await import("@vercel/blob/client");
      return generateClientTokenFromReadWriteToken({
        pathname: key,
        allowedContentTypes: [contentType],
        maximumSizeInBytes: maxBytes,
        addRandomSuffix: false,
        allowOverwrite: false,
        cacheControlMaxAge: ONE_YEAR,
        validUntil: Date.now() + 15 * 60 * 1000,
      });
    },
    async stat(key) {
      const { head, BlobNotFoundError } = await sdk();
      try {
        const h = await head(key);
        return { size: h.size, contentType: h.contentType, url: h.url };
      } catch (e) {
        if (e instanceof BlobNotFoundError) return null;
        throw e;
      }
    },
  };
}

const g = globalThis as unknown as { __dedMediaStorage?: MediaStorage };

export function mediaStorage(): MediaStorage {
  if (g.__dedMediaStorage) return g.__dedMediaStorage;
  const choice = process.env.CMS_MEDIA_STORAGE || (process.env.BLOB_READ_WRITE_TOKEN ? "blob" : "local");
  if (choice !== "local" && choice !== "blob") throw new Error(`ded-cms: CMS_MEDIA_STORAGE must be "local" or "blob", not "${choice}"`);
  return choice === "blob" ? blobStorage() : localStorage();
}

/** Tests: swap the storage backend (null restores the default). */
export function setMediaStorage(storage: MediaStorage | null) {
  g.__dedMediaStorage = storage ?? undefined;
}
