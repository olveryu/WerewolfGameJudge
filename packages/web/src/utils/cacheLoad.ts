/**
 * The client's one promise cache: a lazy load runs once (or once per key) and every caller
 * shares its promise. Retry policy, such as decoding a bitmap again after a delay, belongs inside
 * the load; the cache only sees the load's final outcome.
 *
 * `cacheLoad`, `cacheLoadByKey` and `cacheLoadByObject` keep the first attempt's promise,
 * fulfilled or rejected. React's `use()` re-renders a suspended component when the promise
 * settles, so a cache that started a new attempt after a rejection would suspend again on that
 * re-render instead of delivering the failure to the error boundary. A failed load therefore
 * stays failed for the page's lifetime, and only a page reload starts a new attempt.
 *
 * `cacheFulfilledByKey` keeps only fulfilled loads, for promises no component reads with `use()`.
 *
 * A load that throws synchronously caches nothing: the throw reaches the caller as it is (a
 * missing registry entry, a broken invariant).
 */

/** Caches one lazy load: every call returns the first attempt's promise, fulfilled or rejected. */
export function cacheLoad<T>(load: () => Promise<T>): () => Promise<T> {
  let loading: Promise<T> | null = null;
  return () => (loading ??= load());
}

interface PromiseStore<K, T> {
  get(key: K): Promise<T> | undefined;
  set(key: K, value: Promise<T>): void;
}

function cacheInStore<K, T>(
  store: PromiseStore<K, T>,
  load: (key: K) => Promise<T>,
): (key: K) => Promise<T> {
  return (key) => {
    let loading = store.get(key);
    if (loading === undefined) {
      loading = load(key);
      store.set(key, loading);
    }
    return loading;
  };
}

/**
 * Caches a lazy load per key (ids, URLs, query strings): every call with a key returns that key's
 * first attempt, fulfilled or rejected. Entries live for the page's lifetime.
 */
export function cacheLoadByKey<K, T>(load: (key: K) => Promise<T>): (key: K) => Promise<T> {
  return cacheInStore(new Map<K, Promise<T>>(), load);
}

/**
 * `cacheLoadByKey` for object keys, held weakly: an entry lives as long as its key object, so a
 * key that is replaced (a seat's new residents, a spec no longer referenced) frees its result.
 */
export function cacheLoadByObject<K extends object, T>(
  load: (key: K) => Promise<T>,
): (key: K) => Promise<T> {
  return cacheInStore(new WeakMap<K, Promise<T>>(), load);
}

/**
 * Shares a load per key while it runs and keeps it once fulfilled; a rejected load is dropped
 * when it settles, so the next call with that key loads again. Every caller already waiting sees
 * the same rejection. Never read the result with `use()`: the re-render after a rejection would
 * start a new load and suspend again instead of reaching the error boundary.
 */
export function cacheFulfilledByKey<K, T>(load: (key: K) => Promise<T>): (key: K) => Promise<T> {
  const entries = new Map<K, Promise<T>>();
  return (key) => {
    let loading = entries.get(key);
    if (loading === undefined) {
      loading = load(key).catch((error: unknown) => {
        entries.delete(key);
        throw error;
      });
      entries.set(key, loading);
    }
    return loading;
  };
}
