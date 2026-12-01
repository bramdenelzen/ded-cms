import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Field encryption for code collections (`encrypted: true` on a field).
 *
 * Values are encrypted with AES-256-GCM before they reach Postgres and decrypted when read, so a
 * database dump or backup holds ciphertext only. The key comes from `CMS_ENCRYPTION_KEY`
 * (32 bytes, base64 or hex). Old keys stay readable through `CMS_ENCRYPTION_OLD_KEYS`
 * (comma separated), so a key can be rotated: new values use the current key.
 *
 * A stored value is `{ "$enc": "v1.<key id>.<iv>.<tag>.<ciphertext>" }` (base64url parts). The
 * collection slug and field key are bound in as associated data, so a value copied to another
 * field or collection fails to decrypt instead of showing up there.
 */

export interface EncryptedValue {
  $enc: string;
}

interface Key {
  id: string;
  bytes: Buffer;
}

const b64 = (b: Buffer) => b.toString("base64url");

function parseKey(raw: string, name: string): Key {
  const s = raw.trim();
  const bytes = /^[0-9a-f]{64}$/i.test(s) ? Buffer.from(s, "hex") : Buffer.from(s, "base64");
  if (bytes.length !== 32) {
    throw new Error(`ded-cms: ${name} must be 32 bytes, as 64 hex characters or base64 (e.g. \`openssl rand -base64 32\`)`);
  }
  return { id: createHash("sha256").update(bytes).digest("hex").slice(0, 8), bytes };
}

function keys(): { current: Key | null; all: Map<string, Key> } {
  const env = process.env;
  const current = env.CMS_ENCRYPTION_KEY ? parseKey(env.CMS_ENCRYPTION_KEY, "CMS_ENCRYPTION_KEY") : null;
  const all = new Map<string, Key>();
  if (current) all.set(current.id, current);
  for (const raw of (env.CMS_ENCRYPTION_OLD_KEYS ?? "").split(",").filter((s) => s.trim())) {
    const k = parseKey(raw, "CMS_ENCRYPTION_OLD_KEYS");
    if (!all.has(k.id)) all.set(k.id, k);
  }
  return { current, all };
}

/** Throws a clear error at startup when a collection encrypts fields but no key is set. */
export function assertEncryptionKey(collection: string) {
  if (!keys().current) {
    throw new Error(
      `ded-cms: collection "${collection}" has encrypted fields but CMS_ENCRYPTION_KEY is not set. ` +
        "Generate one with `openssl rand -base64 32` and keep it safe: without it the data can't be read.",
    );
  }
}

const aad = (collection: string, field: string) => Buffer.from(`ded-cms:${collection}:${field}`);

export function isEncrypted(v: unknown): v is EncryptedValue {
  return !!v && typeof v === "object" && !Array.isArray(v) && typeof (v as EncryptedValue).$enc === "string";
}

export function encryptValue(plain: string, collection: string, field: string): EncryptedValue {
  const key = keys().current;
  if (!key) throw new Error("ded-cms: CMS_ENCRYPTION_KEY is not set");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key.bytes, iv);
  cipher.setAAD(aad(collection, field));
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return { $enc: ["v1", key.id, b64(iv), b64(cipher.getAuthTag()), b64(ct)].join(".") };
}

export function decryptValue(v: EncryptedValue, collection: string, field: string): string {
  const [version, keyId, iv, tag, ct] = v.$enc.split(".");
  if (version !== "v1" || ct === undefined) throw new Error(`ded-cms: unknown encrypted value format in "${collection}.${field}"`);
  const key = keys().all.get(keyId);
  if (!key) {
    throw new Error(
      `ded-cms: "${collection}.${field}" was encrypted with key ${keyId}, which is not in CMS_ENCRYPTION_KEY or CMS_ENCRYPTION_OLD_KEYS`,
    );
  }
  const decipher = createDecipheriv("aes-256-gcm", key.bytes, Buffer.from(iv, "base64url"));
  decipher.setAAD(aad(collection, field));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
}

/** Encrypt the fields marked `encrypted` (non-empty strings only; empty values stay empty). */
export function sealData(
  collection: string,
  fields: readonly { key: string; encrypted?: boolean }[],
  data: Record<string, unknown>,
): Record<string, unknown> {
  const enc = fields.filter((f) => f.encrypted);
  if (!enc.length) return data;
  const out = { ...data };
  for (const f of enc) {
    const v = out[f.key];
    if (typeof v === "string" && v !== "") out[f.key] = encryptValue(v, collection, f.key);
  }
  return out;
}

/**
 * Decrypt every encrypted value in an entry's data. Works whether or not the field is still
 * marked `encrypted`, so turning encryption off never strands data.
 */
export function openData<T extends Record<string, unknown> | null>(collection: string, data: T): T {
  if (!data) return data;
  let out: Record<string, unknown> | null = null;
  for (const [k, v] of Object.entries(data)) {
    if (isEncrypted(v)) (out ??= { ...data })[k] = decryptValue(v, collection, k);
  }
  return (out ?? data) as T;
}

/** Keys of fields marked `encrypted`. */
export const encryptedKeys = (fields: readonly { key: string; encrypted?: boolean }[]) =>
  fields.filter((f) => f.encrypted).map((f) => f.key);
