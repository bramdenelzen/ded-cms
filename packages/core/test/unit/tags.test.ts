import { beforeEach, describe, expect, it, vi } from "vitest";

const revalidateTag = vi.fn();
vi.mock("next/cache", () => ({ revalidateTag: (...a: unknown[]) => revalidateTag(...a) }));

import { basePathOf, collectionChanged, entryChanged, flush, pageChanged, routeTags } from "../../src/server/tags";

beforeEach(() => {
  revalidateTag.mockReset();
});

describe("cache tags", () => {
  it("tags a route lookup with its path and the base path an entry could live under", () => {
    expect(basePathOf("/")).toBeNull();
    expect(basePathOf("/about")).toBe("/");
    expect(basePathOf("/blog/hello")).toBe("/blog");
    expect(basePathOf("/blog/")).toBeNull();
    expect(routeTags("/")).toEqual(["ded-cms:all", "ded-cms:path:/"]);
    expect(routeTags("/about")).toEqual(["ded-cms:all", "ded-cms:path:/about", "ded-cms:base:/"]);
    expect(routeTags("/a/b/c")).toEqual(["ded-cms:all", "ded-cms:path:/a/b/c", "ded-cms:base:/a/b"]);
  });

  it("maps a page change to its path, old path, layout or collection", () => {
    expect(pageChanged({ path: "/x", isLayout: false, templateForSlug: null }, { oldPath: "/y" })).toEqual([
      "ded-cms:path:/x",
      "ded-cms:sitemap",
      "ded-cms:path:/y",
      "ded-cms:sitemap",
    ]);
    expect(pageChanged({ path: null, isLayout: true, templateForSlug: null })).toEqual(["ded-cms:layout"]);
    expect(pageChanged({ path: null, isLayout: false, templateForSlug: "posts" }, { collectionBasePath: "/blog" })).toEqual([
      "ded-cms:schema:posts",
      "ded-cms:collection:posts",
      "ded-cms:sitemap",
      "ded-cms:base:/blog",
    ]);
  });

  it("maps entry and collection changes to the reads above them", () => {
    expect(entryChanged({ slug: "posts", basePath: "/blog" }, "e1")).toEqual([
      "ded-cms:entry:e1",
      "ded-cms:collection:posts",
      "ded-cms:base:/blog",
      "ded-cms:sitemap",
    ]);
    expect(entryChanged({ slug: "leads", basePath: null }, "e2")).toEqual(["ded-cms:entry:e2", "ded-cms:collection:leads"]);
    expect(collectionChanged({ slug: "posts", basePath: "/news" }, "/blog")).toEqual([
      "ded-cms:schema:posts",
      "ded-cms:collection:posts",
      "ded-cms:base:/news",
      "ded-cms:sitemap",
      "ded-cms:base:/blog",
      "ded-cms:sitemap",
    ]);
  });

  it("flushes each tag once, expiring it right away", () => {
    flush(["a", "b", "a", null, false, undefined]);
    expect(revalidateTag.mock.calls).toEqual([
      ["a", { expire: 0 }],
      ["b", { expire: 0 }],
    ]);
  });

  it("ignores writes outside a Next.js request", () => {
    revalidateTag.mockImplementation(() => {
      throw new Error("Invariant: static generation store missing in revalidateTag");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() => flush(["a", "b"])).not.toThrow();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("warns instead of failing the write when a flush fails", () => {
    revalidateTag.mockImplementation(() => {
      throw new Error("boom");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() => flush(["a"])).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("boom"));
    warn.mockRestore();
  });
});
