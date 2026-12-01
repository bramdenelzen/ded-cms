import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const fake = await vi.hoisted(async () => (await import("../helpers/fake-next-cache")).createFakeNextCache());
vi.mock("next/cache", () => fake.module);
vi.mock("next/headers", () => ({ headers: async () => ({ get: () => null }) }));
vi.mock("next/server", () => ({ connection: async () => {} }));

import { createCms } from "../../src/server";
import { defineCollection } from "../../src/shared/config";

const saved = process.env.CMS_ENCRYPTION_KEY;
beforeAll(() => {
  process.env.CMS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
});
afterAll(() => {
  if (saved === undefined) delete process.env.CMS_ENCRYPTION_KEY;
  else process.env.CMS_ENCRYPTION_KEY = saved;
});

const config = {
  components: [],
  collections: [
    defineCollection({
      slug: "members",
      name: "Members",
      admin: "inbox",
      fields: { name: { type: "text" }, iban: { type: "text", encrypted: true } },
    }),
  ],
};

const g = globalThis as { __dedSynced?: unknown };
let cms: ReturnType<typeof createCms>;

beforeEach(() => {
  g.__dedSynced = undefined;
  fake.clear();
  cms = createCms(config);
});

describe("encrypted fields and the data cache", () => {
  it("caches ciphertext only, and cms.find still returns plain text", async () => {
    await cms.createEntry("members", { name: "Ann", iban: "NL91ABNA0417164300" });
    const first = await cms.find({ collection: "members" });
    const again = await cms.find({ collection: "members" });
    expect(fake.misses.filter((m) => m === "query")).toHaveLength(1);
    for (const r of [first, again]) expect(r.map((e) => e.data)).toEqual([{ name: "Ann", iban: "NL91ABNA0417164300" }]);
    const cached = fake.bodies().join("\n");
    expect(cached).toContain("Ann");
    expect(cached).not.toContain("NL91");
  });
});
