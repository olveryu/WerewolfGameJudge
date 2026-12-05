/**
 * ApiClient — the client's single HTTP boundary to the Worker.
 *
 * One instance, constructed once with its dependencies; no module-level mutable state.
 * Responsibilities: bearer injection, deadline, network retry for idempotent requests,
 * strict JSON/binary/event-stream response decoding, single-flight refresh on 401, and token
 * freshness for non-HTTP consumers (WebSocket upgrade). Every failure is an `ApiError`.
 */
import {
  isAccessTokenClaimsExpired,
  parseAccessTokenClaims,
} from '@/platform/auth/accessTokenClaims';
import type { AuthTokenStore } from '@/platform/auth/AuthTokenStore';
import { parseTokenPairResponse } from '@/platform/auth/tokenPair';
import type { AuthSession } from '@/services/types/IAuthService';
import { composeAbortSignals, createTimeoutSignal } from '@/utils/abortSignal';

import { ApiError } from './ApiError';

/**
 * - `required`: send bearer; on 401 refresh once and retry with the new token.
 * - `passthrough`: send bearer if present; 401 is returned to the caller (auth service internals).
 * - `none`: no bearer (sign-in, refresh, password reset).
 */
export type ApiAuthMode = 'required' | 'passthrough' | 'none';

type JsonBody = Record<string, unknown>;

interface BaseRequestSpec {
  readonly method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  readonly path: string;
  readonly auth: ApiAuthMode;
  /** Only idempotent requests are retried when fetch() itself fails. */
  readonly idempotent: boolean;
  readonly body?: JsonBody | Blob | FormData;
  readonly headers?: Readonly<Record<string, string>>;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export interface JsonRequestSpec<T> extends BaseRequestSpec {
  readonly decode: (value: unknown) => T;
}

/**
 * A POST whose 2xx body is a server-sent event stream. `consume` reads the decoded text chunks
 * under the same deadline and signal; the request goes through the same bearer, 401 refresh and
 * error envelope as every other request (the stream is only read once the final response is a
 * 2xx). A body that breaks mid-stream is a `network` ApiError; returning early cancels the body.
 */
export interface StreamRequestSpec<T> extends BaseRequestSpec {
  readonly method: 'POST';
  readonly consume: (chunks: AsyncIterable<string>) => Promise<T>;
}

export interface BinaryRequestSpec extends BaseRequestSpec {
  readonly method: 'GET';
  readonly contentType: string;
}

export interface ApiClientLogger {
  debug(message: string, data?: Record<string, unknown>): void;
  info(message: string, data?: Record<string, unknown>): void;
  warn(message: string, data?: Record<string, unknown>): void;
  error(message: string, data?: Record<string, unknown>): void;
}

export interface ApiClientOptions {
  readonly baseUrl: string;
  readonly defaultTimeoutMs: number;
  readonly networkRetry: { readonly attempts: number; readonly baseDelayMs: number };
  readonly tokens: AuthTokenStore;
  readonly fetch: typeof fetch;
  readonly logger: ApiClientLogger;
}

export type RefreshOutcome =
  | { readonly kind: 'refreshed' }
  | { readonly kind: 'expired' }
  /** The refresh request itself failed on the network; the session is kept. */
  | { readonly kind: 'offline'; readonly error: ApiError };

const REFRESH_PATH = '/auth/refresh';

function abortReason(signal: AbortSignal, path: string): ApiError {
  const reason: unknown = signal.reason;
  // AbortSignal.timeout() reasons may come from another realm; match by name, not constructor.
  const isTimeout =
    typeof reason === 'object' &&
    reason !== null &&
    'name' in reason &&
    reason.name === 'TimeoutError';
  return new ApiError({ kind: isTimeout ? 'timeout' : 'aborted', path, cause: reason });
}

function readErrorReason(body: unknown): string | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
  const reason =
    'reason' in body && typeof body.reason === 'string' && body.reason.length > 0
      ? body.reason
      : null;
  const middlewareError =
    'error' in body && typeof body.error === 'string' && body.error.length > 0 ? body.error : null;
  if ((reason === null) === (middlewareError === null)) return null;
  return reason ?? middlewareError;
}

/** The body's decoded text; a read failure is a `network` ApiError (#send reclassifies aborts). */
async function* readTextChunks(
  body: ReadableStream<Uint8Array>,
  path: string,
  status: number,
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let finished = false;
  try {
    while (true) {
      let result: ReadableStreamReadResult<Uint8Array>;
      try {
        result = await reader.read();
      } catch (cause) {
        finished = true;
        throw new ApiError({ kind: 'network', path, status, cause });
      }
      if (result.done) {
        finished = true;
        const tail = decoder.decode();
        if (tail.length > 0) yield tail;
        return;
      }
      yield decoder.decode(result.value, { stream: true });
    }
  } finally {
    // A consumer that stops early (the reply ended) releases the connection.
    if (!finished) await reader.cancel();
    reader.releaseLock();
  }
}

function wait(delayMs: number, signal: AbortSignal, path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortReason(signal, path));
      return;
    }
    const handleAbort = (): void => {
      clearTimeout(timer);
      reject(abortReason(signal, path));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', handleAbort);
      resolve();
    }, delayMs);
    signal.addEventListener('abort', handleAbort, { once: true });
  });
}

export class ApiClient {
  readonly #options: ApiClientOptions;
  #refreshInFlight: {
    readonly session: AuthSession | null;
    readonly promise: Promise<RefreshOutcome>;
  } | null = null;

  constructor(options: ApiClientOptions) {
    if (options.baseUrl.endsWith('/')) throw new Error('ApiClient baseUrl must not end with "/"');
    this.#options = options;
  }

  /** Send a request whose 2xx body is JSON decoded by `spec.decode`. */
  async json<T>(spec: JsonRequestSpec<T>): Promise<T> {
    return this.#execute(spec, (response) => this.#readJson(response, spec.path, spec.decode));
  }

  /** Download a binary 2xx body whose content type must match exactly. */
  async binary(spec: BinaryRequestSpec): Promise<ArrayBuffer> {
    return this.#execute(spec, (response) =>
      this.#readBinary(response, spec.path, spec.contentType),
    );
  }

  /** Send a request whose 2xx body is an event stream read by `spec.consume`. */
  async stream<T>(spec: StreamRequestSpec<T>): Promise<T> {
    return this.#execute(spec, (response) => this.#readStream(response, spec.path, spec.consume));
  }

  /**
   * Return a non-expired access token for non-HTTP consumers, refreshing when the local claims
   * say it is expired. `null` means there is no session or refresh proved it dead.
   */
  async ensureFreshAccessToken(): Promise<string | null> {
    const { tokens } = this.#options;
    const token = tokens.accessToken;
    if (token === null) return null;
    if (!this.#isLocallyExpired(token)) return token;

    const session = tokens.session;
    const outcome = await this.#refreshOnce();
    if (outcome.kind === 'expired') return null;
    this.#assertSession(session, REFRESH_PATH);
    if (outcome.kind === 'refreshed') return tokens.accessToken;
    return token;
  }

  /** Exchange the stored refresh token once; concurrent callers share one network round trip. */
  refresh(): Promise<RefreshOutcome> {
    return this.#refreshOnce();
  }

  #isLocallyExpired(token: string): boolean {
    try {
      return isAccessTokenClaimsExpired(parseAccessTokenClaims(token));
    } catch {
      return true;
    }
  }

  #assertSession(session: AuthSession | null, path: string): void {
    if (this.#options.tokens.session !== session) {
      throw new ApiError({
        kind: 'aborted',
        path,
        cause: new DOMException('Authentication changed', 'AbortError'),
      });
    }
  }

  async #execute<T>(spec: BaseRequestSpec, read: (response: Response) => Promise<T>): Promise<T> {
    const { tokens, logger } = this.#options;
    const session = tokens.session;
    logger.debug(spec.method, { path: spec.path });

    const first = await this.#send(spec, this.#bearer(spec.auth), async (response) => {
      this.#assertSession(session, spec.path);
      if (response.status === 401 && spec.auth === 'required') {
        return {
          kind: 'unauthorized',
          error: await this.#readHttpError(response, spec.path),
        } as const;
      }
      return { kind: 'settled', value: await this.#settle(response, spec.path, read) } as const;
    });
    if (first.kind === 'settled') return first.value;

    const outcome = await this.#refreshOnce(spec.signal, spec.path);
    if (outcome.kind === 'expired') {
      throw new ApiError({ kind: 'http', path: spec.path, status: 401, reason: 'AUTH_EXPIRED' });
    }
    this.#assertSession(session, spec.path);
    if (outcome.kind === 'offline') {
      // The request was refused with an expired token and the refresh never reached the server:
      // the failure is the network, not the credentials (the first 401 is already logged).
      throw new ApiError({ kind: outcome.error.kind, path: spec.path, cause: outcome.error });
    }
    return this.#send(spec, this.#bearer(spec.auth), async (response) => {
      this.#assertSession(session, spec.path);
      if (response.status === 401 && spec.auth === 'required') {
        logger.error('request still unauthorized after a successful token refresh', {
          path: spec.path,
        });
      }
      return this.#settle(response, spec.path, read);
    });
  }

  async #settle<T>(
    response: Response,
    path: string,
    read: (response: Response) => Promise<T>,
  ): Promise<T> {
    if (!response.ok) throw await this.#readHttpError(response, path);
    return read(response);
  }

  #bearer(auth: ApiAuthMode): Record<string, string> {
    if (auth === 'none') return {};
    const token = this.#options.tokens.accessToken;
    return token === null ? {} : { Authorization: `Bearer ${token}` };
  }

  async #send<T>(
    spec: BaseRequestSpec,
    authHeaders: Record<string, string>,
    read: (response: Response) => Promise<T>,
  ): Promise<T> {
    const { baseUrl, defaultTimeoutMs, networkRetry, fetch: fetchImpl, logger } = this.#options;
    const headers: Record<string, string> = { ...spec.headers, ...authHeaders };
    let body: BodyInit | undefined;
    if (spec.body instanceof Blob || spec.body instanceof FormData) {
      body = spec.body;
    } else if (spec.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(spec.body);
    }

    const timeoutSignal = createTimeoutSignal(spec.timeoutMs ?? defaultTimeoutMs);
    const composition = composeAbortSignals(
      spec.signal === undefined ? [timeoutSignal] : [spec.signal, timeoutSignal],
    );
    const init: RequestInit = { method: spec.method, headers, body, signal: composition.signal };
    const url = `${baseUrl}${spec.path}`;
    const maxAttempts = spec.idempotent ? networkRetry.attempts + 1 : 1;

    try {
      let response: Response;
      for (let attempt = 1; ; attempt += 1) {
        try {
          response = await fetchImpl(url, init);
          break;
        } catch (error) {
          if (composition.signal.aborted) throw abortReason(composition.signal, spec.path);
          if (!(error instanceof TypeError)) throw error;
          if (attempt === maxAttempts) {
            throw new ApiError({ kind: 'network', path: spec.path, cause: error });
          }
          const delayMs = networkRetry.baseDelayMs * 2 ** (attempt - 1);
          logger.debug('fetch failed, retrying', { path: spec.path, attempt, delayMs });
          await wait(delayMs, composition.signal, spec.path);
        }
      }
      // Body consumption shares the fetch deadline, but body failures are never retried.
      const result = await read(response);
      // Error-envelope decoding can absorb a stream rejection; do not start a refresh after abort.
      if (composition.signal.aborted) throw abortReason(composition.signal, spec.path);
      return result;
    } catch (error) {
      if (composition.signal.aborted) throw abortReason(composition.signal, spec.path);
      throw error;
    } finally {
      composition.dispose();
    }
  }

  async #readHttpError(response: Response, path: string): Promise<ApiError> {
    const contentType = response.headers.get('content-type') ?? '';
    const status = response.status;
    if (!contentType.includes('application/json')) {
      this.#options.logger.warn('HTTP error without JSON body', { path, status });
      return new ApiError({ kind: 'http', path, status, reason: 'SERVER_ERROR', body: null });
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch (cause) {
      return new ApiError({
        kind: 'http',
        path,
        status,
        reason: 'SERVER_ERROR',
        body: null,
        cause,
      });
    }
    const reason = readErrorReason(body);
    this.#options.logger.warn('HTTP error', { path, status, reason });
    return new ApiError({
      kind: 'http',
      path,
      status,
      reason: reason ?? 'SERVER_ERROR',
      body,
      cause: reason === null ? new Error(`Invalid HTTP error envelope for ${path}`) : undefined,
    });
  }

  async #readJson<T>(response: Response, path: string, decode: (value: unknown) => T): Promise<T> {
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      throw new ApiError({
        kind: 'contract',
        path,
        status: response.status,
        body: { contentType },
        cause: new Error('Successful response is not JSON'),
      });
    }
    let text: string;
    try {
      text = await response.text();
    } catch (cause) {
      throw new ApiError({ kind: 'network', path, status: response.status, cause });
    }
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch (cause) {
      throw new ApiError({ kind: 'contract', path, status: response.status, body: text, cause });
    }
    try {
      return decode(value);
    } catch (cause) {
      throw new ApiError({ kind: 'contract', path, status: response.status, body: value, cause });
    }
  }

  async #readStream<T>(
    response: Response,
    path: string,
    consume: (chunks: AsyncIterable<string>) => Promise<T>,
  ): Promise<T> {
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.startsWith('text/event-stream') || response.body === null) {
      throw new ApiError({
        kind: 'contract',
        path,
        status: response.status,
        body: { contentType, hasBody: response.body !== null },
        cause: new Error('Successful response is not an event stream'),
      });
    }
    return consume(readTextChunks(response.body, path, response.status));
  }

  async #readBinary(response: Response, path: string, contentType: string): Promise<ArrayBuffer> {
    const actual = response.headers.get('content-type') ?? '';
    if (actual !== contentType) {
      throw new ApiError({
        kind: 'contract',
        path,
        status: response.status,
        body: { expectedContentType: contentType, contentType: actual },
      });
    }
    try {
      return await response.arrayBuffer();
    } catch (cause) {
      throw new ApiError({ kind: 'network', path, status: response.status, cause });
    }
  }

  async #refreshOnce(signal?: AbortSignal, path = REFRESH_PATH): Promise<RefreshOutcome> {
    const { tokens } = this.#options;
    const session = tokens.session;
    if (this.#refreshInFlight === null || this.#refreshInFlight.session !== session) {
      const promise = this.#performRefresh(session, path).finally(() => {
        if (this.#refreshInFlight?.promise === promise) this.#refreshInFlight = null;
      });
      this.#refreshInFlight = { session, promise };
    }
    const inFlight = this.#refreshInFlight.promise;
    if (signal === undefined) return inFlight;
    if (signal.aborted) throw abortReason(signal, path);
    let handleAbort: (() => void) | null = null;
    const aborted = new Promise<never>((_resolve, reject) => {
      handleAbort = () => reject(abortReason(signal, path));
      signal.addEventListener('abort', handleAbort, { once: true });
    });
    try {
      return await Promise.race([inFlight, aborted]);
    } finally {
      if (handleAbort !== null) signal.removeEventListener('abort', handleAbort);
    }
  }

  /** `path` is the request that started the refresh, for the logs. */
  async #performRefresh(session: AuthSession | null, path: string): Promise<RefreshOutcome> {
    const { tokens, logger } = this.#options;
    const refreshToken = tokens.refreshToken;
    if (refreshToken === null) return { kind: 'expired' };
    try {
      const pair = await this.json({
        method: 'POST',
        path: REFRESH_PATH,
        auth: 'none',
        // The Worker replays the same successor for a lost rotation response.
        idempotent: true,
        body: { refresh_token: refreshToken },
        decode: parseTokenPairResponse,
      });
      this.#assertSession(session, REFRESH_PATH);
      tokens.saveTokens(pair.access_token, pair.refresh_token);
      logger.info('token refresh succeeded', { path });
      return { kind: 'refreshed' };
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.kind === 'aborted') throw error;
      if (error.kind === 'http' && error.status === 401) {
        this.#assertSession(session, REFRESH_PATH);
        logger.warn('refresh token rejected; session expired');
        tokens.expire();
        return { kind: 'expired' };
      }
      if (error.kind === 'network' || error.kind === 'timeout') {
        logger.warn('token refresh offline', { kind: error.kind, path });
        return { kind: 'offline', error };
      }
      throw error;
    }
  }
}
