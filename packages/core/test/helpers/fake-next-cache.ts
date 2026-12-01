/**
 * A stand-in for `next/cache` with the semantics ded-cms relies on:
 * - `unstable_cache` stores JSON per key with its tags; a nested call is not cached on its own.
 * - `revalidateTag(tag, { expire: 0 })` expires every entry carrying the tag, so the next read misses.
 *
 * `misses` lists the cache names that ran their function, so tests can see what hit the database.
 */
import { AsyncLocalStorage } from "node:async_hooks";

type Entry = { body: string; tags: string[]; at: number };

export function createFakeNextCache() {
  const store = new Map<string, Entry>();
  const expiredAt = new Map<string, number>();
  const misses: string[] = [];
  const missKeys: string[][] = [];
  const revalidated: string[] = [];
  let clock = 0;
  // Like Next.js, nesting is per call chain: concurrent reads are not nested in each other.
  const inside = new AsyncLocalStorage<true>();

  const options: { keyParts: string[]; tags: string[]; revalidate?: number | false }[] = [];

  function unstable_cache<T>(fn: () => Promise<T>, keyParts: string[], opts: { tags?: string[]; revalidate?: number | false } = {}) {
    if (opts.revalidate === 0) throw new Error("Invariant revalidate: 0 can not be passed to unstable_cache()");
    for (const t of opts.tags ?? []) if (t.length > 256) throw new Error(`tag too long: ${t}`);
    options.push({ keyParts, tags: opts.tags ?? [], revalidate: opts.revalidate });
    return async (): Promise<T> => {
      const key = JSON.stringify(keyParts);
      const tags = opts.tags ?? [];
      if (inside.getStore()) return fn();
      const hit = store.get(key);
      if (hit && !hit.tags.some((t) => (expiredAt.get(t) ?? -1) >= hit.at)) return JSON.parse(hit.body);
      misses.push(keyParts[2]);
      missKeys.push(keyParts);
      // Like Next.js, a result that throws is not stored.
      const value = await inside.run(true, fn);
      store.set(key, { body: JSON.stringify(value), tags, at: ++clock });
      return value;
    };
  }

  function revalidateTag(tag: string, profile?: unknown) {
    if (JSON.stringify(profile) !== JSON.stringify({ expire: 0 })) throw new Error(`expected { expire: 0 }, got ${JSON.stringify(profile)}`);
    revalidated.push(tag);
    expiredAt.set(tag, ++clock);
  }

  return {
    module: { unstable_cache, revalidateTag },
    misses,
    /** The full key of each miss. */
    missKeys,
    revalidated,
    /** The options of every unstable_cache call. */
    options,
    /** How many results are stored. */
    size: () => store.size,
    /** Every stored result as the JSON that would be written to the cache. */
    bodies: () => [...store.values()].map((e) => e.body),
    /** Forget what was recorded (not what is cached). */
    reset() {
      misses.length = 0;
      missKeys.length = 0;
      revalidated.length = 0;
      options.length = 0;
    },
    clear() {
      store.clear();
      expiredAt.clear();
      this.reset();
    },
  };
}
