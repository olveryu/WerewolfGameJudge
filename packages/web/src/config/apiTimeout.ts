/**
 * API request timeout defaults, free of `import.meta` so Node tooling (the e2e suite) reads the
 * same value and parser as the client.
 */

/** Default API request timeout: the first TLS handshake from China to Cloudflare can take 3–5 s. */
export const DEFAULT_API_TIMEOUT_MS = 12000;

/**
 * Parse an API timeout override.
 *
 * @returns undefined when no override is set
 * @throws {Error} When the override is not a positive integer
 */
export function parseApiTimeoutMs(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`VITE_API_TIMEOUT_MS must be a positive integer, got "${raw}"`);
  }
  return parsed;
}
