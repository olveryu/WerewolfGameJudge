/**
 * Caches one lazy load: every call returns the first attempt's promise, fulfilled or rejected.
 * React's `use()` re-renders a suspended component when the promise settles, so a cache that
 * started a new attempt after a rejection would suspend again on that re-render instead of
 * delivering the failure to the error boundary. A failed load therefore stays failed for the
 * page's lifetime; the error boundary reports it once and offers a reload.
 */
export function cacheLoad<T>(load: () => Promise<T>): () => Promise<T> {
  let loading: Promise<T> | null = null;
  return () => (loading ??= load());
}
