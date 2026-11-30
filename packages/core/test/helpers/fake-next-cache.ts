/**
 * A stand-in for `next/cache` with the semantics ded-cms relies on:
 * - `unstable_cache` stores JSON per key with its tags; a nested call is not cached on its own.
 * - `revalidateTag(tag, { expire: 0 })` expires every entry carrying the tag, so the next read misses.
 *
 * `misses` lists the cache names that ran their function, so tests can see what hit the database.
 */
type Entry = { body: string; tags: string[]; at: number };

export function createFakeNextCache() {
  const store = new Map<string, Entry>();
  const expiredAt = new Map<string, number>();
  const misses: string[] = [];
  const revalidated: string[] = [];
  let clock = 0;
  let depth = 0;

  function unstable_cache<T>(fn: () => Promise<T>, keyParts: string[], opts: { tags?: string[] } = {}) {
    return async (): Promise<T> => {
      const key = JSON.stringify(keyParts);
      const tags = opts.tags ?? [];
      if (depth > 0) return fn();
      const hit = store.get(key);
      if (hit && !hit.tags.some((t) => (expiredAt.get(t) ?? -1) >= hit.at)) return JSON.parse(hit.body);
      misses.push(keyParts[2]);
      depth++;
      try {
        const value = await fn();
        store.set(key, { body: JSON.stringify(value), tags, at: ++clock });
        return value;
      } finally {
        depth--;
      }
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
    revalidated,
    /** Forget what was recorded (not what is cached). */
    reset() {
      misses.length = 0;
      revalidated.length = 0;
    },
    clear() {
      store.clear();
      expiredAt.clear();
      this.reset();
    },
  };
}
