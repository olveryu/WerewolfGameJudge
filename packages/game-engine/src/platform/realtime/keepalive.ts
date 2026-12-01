/**
 * Realtime keepalive contract shared by room clients and the Worker room gateway.
 *
 * The keepalive answers two independent questions, and the evidence for one never answers the
 * other:
 *
 * - The client asks whether its path to the server is alive. Any inbound frame proves it.
 * - The server asks whether the client is still there. Only the client's own keepalive request
 *   proves it: the runtime answers the request at the edge without waking the Durable Object, and
 *   the time of that answer is the one signal about a client the server reads for free.
 *
 * So a visible client sends the request the moment its socket goes live and then on its own
 * clock, whatever else flows on the socket, and the server may close a socket whose last request
 * is older than the stale threshold.
 */

/** The literal text a client sends; never parsed as a protocol frame. */
export const KEEPALIVE_REQUEST = 'ping';
/** The literal text the runtime answers with. */
export const KEEPALIVE_RESPONSE = 'pong';

/** After its first request a live, visible client sends one per interval, independent of other traffic. */
export const KEEPALIVE_INTERVAL_MS = 25_000;
/** A client that sees no inbound frame this long after a request treats its socket as dead. */
export const KEEPALIVE_RESPONSE_TIMEOUT_MS = 10_000;
/**
 * A socket silent this long is half-open. Two intervals plus one response wait: one lost request
 * is tolerated, two in a row are not.
 */
export const KEEPALIVE_STALE_AFTER_MS = 2 * KEEPALIVE_INTERVAL_MS + KEEPALIVE_RESPONSE_TIMEOUT_MS;

/**
 * Whether the server may close a socket as half-open.
 *
 * @param input.connectedAtMs when the socket was accepted
 * @param input.lastKeepaliveAtMs when the last keepalive request was answered; null before the first
 * @param input.nowMs the time of the check
 */
export function isKeepaliveStale(input: {
  readonly connectedAtMs: number;
  readonly lastKeepaliveAtMs: number | null;
  readonly nowMs: number;
}): boolean {
  const lastSeenMs = input.lastKeepaliveAtMs ?? input.connectedAtMs;
  return input.nowMs - lastSeenMs > KEEPALIVE_STALE_AFTER_MS;
}
