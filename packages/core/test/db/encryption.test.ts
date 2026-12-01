import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as cols from "../../src/server/collections";
import { sql } from "../../src/server/db";
import * as inbox from "../../src/server/inbox";

const saved = process.env.CMS_ENCRYPTION_KEY;
beforeAll(() => {
  process.env.CMS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
});
afterAll(() => {
  if (saved === undefined) delete process.env.CMS_ENCRYPTION_KEY;
  else process.env.CMS_ENCRYPTION_KEY = saved;
});

const members = {
  slug: "members",
  name: "Members",
  admin: "inbox" as const,
  fields: { name: { type: "text" as const }, iban: { type: "text" as const, encrypted: true } },
};

beforeEach(async () => {
  await cols.syncCodeCollections([members]);
});

const add = (data: Record<string, unknown>) => cols.createEntry("members", { data, publish: true }, { includeCode: true });
const raw = async (id: string) => (await sql()`select data, published_data from cms_entries where id = ${id}`)[0];

describe("encrypted fields", () => {
  it("stores ciphertext and returns plain text", async () => {
    const e = await add({ name: "Ann", iban: "NL91ABNA0417164300" });
    expect(e.data).toEqual({ name: "Ann", iban: "NL91ABNA0417164300" });
    expect(e.status).toBe("published");
    const row = await raw(e.id);
    expect(JSON.stringify(row)).not.toContain("NL91");
    expect(row.data.name).toBe("Ann");
    expect(row.data.iban).toEqual({ $enc: expect.stringMatching(/^v1\./) });
  });

  it("decrypts in the inbox and in cms.find, and leaves encrypted fields out of search", async () => {
    await add({ name: "Ann", iban: "NL91ABNA0417164300" });
    const { entries } = await inbox.listInboxEntries("members");
    expect(entries[0].data).toEqual({ name: "Ann", iban: "NL91ABNA0417164300" });
    expect((await cols.queryEntries({ collection: "members" }, { includeCode: true }))[0].data.iban).toBe("NL91ABNA0417164300");
    expect((await inbox.listInboxEntries("members", { q: "Ann" })).total).toBe(1);
    expect((await inbox.listInboxEntries("members", { q: "NL91" })).total).toBe(0);
    expect((await inbox.listInboxEntries("members", { q: "v1." })).total).toBe(0);
  });

  it("ignores filters and sorting on encrypted fields", async () => {
    await add({ name: "Ann", iban: "NL91ABNA0417164300" });
    const all = await cols.queryEntries(
      { collection: "members", filters: [{ field: "iban", op: "eq", value: "nope" }], sort: { field: "iban", dir: "asc" } },
      { includeCode: true },
    );
    expect(all).toHaveLength(1);
  });

  it("still reads values after the field is no longer marked encrypted", async () => {
    const e = await add({ name: "Ann", iban: "NL91ABNA0417164300" });
    await cols.syncCodeCollections([{ ...members, fields: { ...members.fields, iban: { type: "text" } } }]);
    expect((await inbox.listInboxEntries("members")).entries[0].data.iban).toBe("NL91ABNA0417164300");
    expect((await raw(e.id)).data.iban.$enc).toBeDefined();
  });

  it("refuses to start without a key", async () => {
    const key = process.env.CMS_ENCRYPTION_KEY;
    delete process.env.CMS_ENCRYPTION_KEY;
    try {
      await expect(cols.syncCodeCollections([members])).rejects.toThrow(/CMS_ENCRYPTION_KEY is not set/);
    } finally {
      process.env.CMS_ENCRYPTION_KEY = key;
    }
  });

  it("doesn't let marketer collections turn on encryption", async () => {
    await cols.createCollection({ slug: "posts", name: "Posts" });
    const c = await cols.addField("posts", { key: "secret", label: "Secret", type: "text", encrypted: true });
    expect(c.fields.find((f) => f.key === "secret")?.encrypted).toBeUndefined();
  });
});
