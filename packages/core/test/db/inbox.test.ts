import { beforeEach, describe, expect, it } from "vitest";
import * as cols from "../../src/server/collections";
import { sql } from "../../src/server/db";
import * as inbox from "../../src/server/inbox";

beforeEach(async () => {
  await cols.syncCodeCollections([
    { slug: "leads", name: "Leads", admin: "inbox", fields: { name: { type: "text" }, message: { type: "textarea" } } },
    { slug: "bugs", name: "Bug reports", admin: "inbox", fields: { title: { type: "text" } } },
    { slug: "flags", name: "Flags", fields: { key: { type: "text" } } },
  ]);
  await cols.createCollection({ slug: "posts", name: "Posts" });
});

const add = async (slug: string, data: Record<string, unknown>) => {
  const e = await cols.createEntry(slug, { data, publish: true }, { includeCode: true });
  await sql()`select pg_sleep(0.005)`;
  return e;
};

describe("inbox", () => {
  it("lists only code collections with admin: inbox, with counts", async () => {
    const a = await add("leads", { name: "Ann" });
    await add("leads", { name: "Bob" });
    await inbox.setRead("leads", a.id, true);
    expect(await inbox.listInboxes()).toEqual([
      { slug: "bugs", name: "Bug reports", fields: [{ key: "title", label: "Title", type: "text", required: false }], total: 0, unread: 0 },
      { slug: "leads", name: "Leads", fields: expect.any(Array), total: 2, unread: 1 },
    ]);
  });

  it("lists entries newest first with read state, and searches", async () => {
    await add("leads", { name: "Ann", message: "Need a quote" });
    await add("leads", { name: "Bob", message: "Hello" });
    const { entries, total } = await inbox.listInboxEntries("leads");
    expect(total).toBe(2);
    expect(entries.map((e) => e.data.name)).toEqual(["Bob", "Ann"]);
    expect(entries[0]).toEqual({ id: expect.any(String), data: { name: "Bob", message: "Hello" }, createdAt: expect.any(String), readAt: null });
    const found = await inbox.listInboxEntries("leads", { q: "quote" });
    expect([found.total, found.entries[0].data.name]).toEqual([1, "Ann"]);
  });

  it("clamps the limit to 1..500 and paginates", async () => {
    for (const name of ["a", "b", "c"]) await add("leads", { name });
    expect((await inbox.listInboxEntries("leads", { limit: 0 })).entries).toHaveLength(1);
    expect((await inbox.listInboxEntries("leads", { limit: 1, offset: 2 })).entries[0].data.name).toBe("a");
  });

  it("marks read and unread", async () => {
    const e = await add("leads", { name: "Ann" });
    await inbox.setRead("leads", e.id, true);
    expect((await inbox.listInboxEntries("leads")).entries[0].readAt).toEqual(expect.any(String));
    await inbox.setRead("leads", e.id, false);
    expect((await inbox.listInboxEntries("leads")).entries[0].readAt).toBeNull();
  });

  it("deletes messages", async () => {
    const e = await add("leads", { name: "Ann" });
    await inbox.deleteInboxEntry("leads", e.id);
    expect((await inbox.listInboxEntries("leads")).total).toBe(0);
  });

  it("404s for collections that are not inboxes", async () => {
    for (const slug of ["flags", "posts", "nope"]) {
      await expect(inbox.listInboxEntries(slug)).rejects.toMatchObject({ status: 404, message: "Inbox not found" });
    }
  });

  it("can't touch a message through another inbox or with a bad id", async () => {
    const e = await add("leads", { name: "Ann" });
    await expect(inbox.setRead("bugs", e.id, true)).rejects.toMatchObject({ status: 404 });
    await expect(inbox.deleteInboxEntry("bugs", e.id)).rejects.toMatchObject({ status: 404 });
    await expect(inbox.setRead("leads", "x", true)).rejects.toMatchObject({ status: 404 });
    expect((await inbox.listInboxEntries("leads")).total).toBe(1);
  });
});
