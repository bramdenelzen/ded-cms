import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assertEncryptionKey, decryptValue, encryptValue, isEncrypted, openData, sealData } from "../../src/server/encryption";

const KEY = randomBytes(32).toString("base64");
const env = process.env;
let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = { key: env.CMS_ENCRYPTION_KEY, old: env.CMS_ENCRYPTION_OLD_KEYS };
  env.CMS_ENCRYPTION_KEY = KEY;
  delete env.CMS_ENCRYPTION_OLD_KEYS;
});
afterEach(() => {
  for (const [name, v] of [["CMS_ENCRYPTION_KEY", saved.key], ["CMS_ENCRYPTION_OLD_KEYS", saved.old]] as const) {
    if (v === undefined) delete env[name];
    else env[name] = v;
  }
});

describe("field encryption", () => {
  it("round-trips a value and never stores the plain text", () => {
    const v = encryptValue("NL91ABNA0417164300", "members", "iban");
    expect(isEncrypted(v)).toBe(true);
    expect(v.$enc).not.toContain("NL91");
    expect(decryptValue(v, "members", "iban")).toBe("NL91ABNA0417164300");
  });

  it("uses a fresh IV, so equal values encrypt differently", () => {
    expect(encryptValue("same", "c", "f").$enc).not.toBe(encryptValue("same", "c", "f").$enc);
  });

  it("refuses a value moved to another field or collection", () => {
    const v = encryptValue("secret", "members", "iban");
    expect(() => decryptValue(v, "members", "phone")).toThrow();
    expect(() => decryptValue(v, "leads", "iban")).toThrow();
  });

  it("refuses tampered ciphertext", () => {
    const v = encryptValue("secret", "c", "f");
    const parts = v.$enc.split(".");
    parts[4] = Buffer.from("x" + Buffer.from(parts[4], "base64url").toString("latin1"), "latin1").toString("base64url");
    expect(() => decryptValue({ $enc: parts.join(".") }, "c", "f")).toThrow();
  });

  it("accepts hex keys and rejects keys of the wrong length", () => {
    env.CMS_ENCRYPTION_KEY = randomBytes(32).toString("hex");
    expect(decryptValue(encryptValue("x", "c", "f"), "c", "f")).toBe("x");
    env.CMS_ENCRYPTION_KEY = "too-short";
    expect(() => encryptValue("x", "c", "f")).toThrow(/32 bytes/);
  });

  it("reads values written with an old key after rotation", () => {
    const v = encryptValue("before", "c", "f");
    env.CMS_ENCRYPTION_OLD_KEYS = KEY;
    env.CMS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    expect(decryptValue(v, "c", "f")).toBe("before");
    delete env.CMS_ENCRYPTION_OLD_KEYS;
    expect(() => decryptValue(v, "c", "f")).toThrow(/not in CMS_ENCRYPTION_KEY or CMS_ENCRYPTION_OLD_KEYS/);
  });

  it("seals only marked, non-empty fields and opens every encrypted value", () => {
    const fields = [{ key: "name" }, { key: "iban", encrypted: true }, { key: "note", encrypted: true }];
    const sealed = sealData("m", fields, { name: "Ann", iban: "NL91", note: "" });
    expect(sealed.name).toBe("Ann");
    expect(sealed.note).toBe("");
    expect(isEncrypted(sealed.iban)).toBe(true);
    expect(openData("m", sealed)).toEqual({ name: "Ann", iban: "NL91", note: "" });
    expect(openData("m", null)).toBeNull();
  });

  it("explains a missing key", () => {
    delete env.CMS_ENCRYPTION_KEY;
    expect(() => assertEncryptionKey("members")).toThrow(/"members" has encrypted fields but CMS_ENCRYPTION_KEY is not set/);
  });
});
