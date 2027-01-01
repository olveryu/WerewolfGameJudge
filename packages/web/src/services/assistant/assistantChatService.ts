/**
 * Assistant chat service: posts one structured ask to the game's assistant route on the API Worker
 * and streams the reply (OpenAI-compatible SSE from Gemini).
 *
 * The request goes through `ApiClient.stream` (bearer, 401 refresh, deadline, error envelope), so
 * every failure arrives as an `ApiError` and is mapped here exactly once to what the player sees.
 * The client sends the viewer's context, the recent history and the ask; the Worker builds every
 * prompt. This module never sees a system prompt, an API key or game state.
 */

import { GAME_REGISTRY } from '@game-judge/game-engine/games/registry';
import {
  ASSISTANT_MAX_HISTORY_MESSAGES,
  type AssistantFailureReason,
  type AssistantHistoryMessage,
  getAssistantRoutePath,
  isAssistantFailureReason,
} from '@game-judge/game-engine/platform/assistant';
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { z } from 'zod';

import { NETWORK_ERROR, SESSION_EXPIRED } from '@/config/errorMessages';
import type { StreamRequestSpec } from '@/platform/http/ApiClient';
import { ApiError } from '@/platform/http/ApiError';
import { apiClient } from '@/platform/http/client';
import { describeValue, log } from '@/utils/logger';

const serviceLog = log.extend('Assistant');

/** Playground replaces only the stream endpoint, retaining the request and reply contracts. */
export const assistantTransport = {
  stream: <T>(spec: StreamRequestSpec<T>) => apiClient.stream(spec),
};

const REQUEST_TIMEOUT_MS = 30_000;
const LOGGED_FRAME_LENGTH = 200;
const DONE_FRAME = '[DONE]';

/** The route path of a game's assistant; a game without the declared route cannot ask. */
export function assistantRoutePath(gameType: GameType): string {
  if (!GAME_REGISTRY[gameType].hasAssistant) {
    throw new Error(`[FAIL-FAST] ${gameType} declares no assistant route`);
  }
  return getAssistantRoutePath(gameType);
}

/** Where the ask was made: the log fields every failure carries (never the player's words). */
export interface AssistantAskScope {
  readonly gameType: GameType;
  readonly roomId: string;
}

/** The body the Worker validates with the game's request schema. */
export interface AssistantRequestBody {
  readonly context: unknown;
  readonly history: readonly AssistantHistoryMessage[];
  readonly ask: { readonly kind: string };
}

/** A failure the player sees: a rule refusal is a neutral notice, anything else an error. */
export interface AssistantFailure {
  readonly tone: 'notice' | 'error';
  readonly title: string;
  readonly message: string;
}

/**
 * How one ask ended. `cancelled` is the caller's own abort (closing the window, a newer ask);
 * the text already delivered through `onDelta` is the caller's to keep.
 */
export type AssistantAskOutcome =
  | { readonly kind: 'answered' }
  | { readonly kind: 'failed'; readonly failure: AssistantFailure }
  | { readonly kind: 'cancelled' };

const SEND_FAILED = '发送失败';

const UNAVAILABLE: AssistantFailure = {
  tone: 'error',
  title: SEND_FAILED,
  message: 'AI 服务暂时不可用，请稍后重试',
};
const STREAM_CUT: AssistantFailure = { tone: 'error', title: '回答中断', message: '请稍后重试' };

/** Every reason the assistant route answers with (`ASSISTANT_FAILURE_REASONS`). */
const ROUTE_FAILURES: Readonly<Record<AssistantFailureReason, AssistantFailure>> = {
  RATE_LIMITED: { tone: 'notice', title: '问得太快了', message: '稍等一会儿再问' },
  QUOTA_EXHAUSTED: { tone: 'notice', title: '今天的额度用完了', message: '明天再来问吧' },
  AI_UNAVAILABLE: UNAVAILABLE,
  GEMINI_REQUEST_REJECTED: UNAVAILABLE,
};

/** One SSE data frame of the OpenAI-compatible stream (external provider payload). */
const streamFrameSchema = z.object({
  choices: z.array(z.object({ delta: z.object({ content: z.string().optional() }) })),
});

/** jsonBody's 400 (`platform/http/jsonBody.ts`): `detail` says what the schema rejected. */
const validationDetailSchema = z.object({ detail: z.string() });

/** The reply text of one data frame, or null when the frame cannot be read. */
function readDelta(data: string): string | null {
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  const frame = streamFrameSchema.safeParse(value);
  if (!frame.success) return null;
  return frame.data.choices.map((choice) => choice.delta.content ?? '').join('');
}

/** Reads the SSE body until `[DONE]`; a bad frame or an end before it is a cut-off reply. */
async function consumeReply(
  chunks: AsyncIterable<string>,
  scope: AssistantAskScope,
  onDelta: (text: string) => void,
): Promise<AssistantAskOutcome> {
  let buffer = '';
  for await (const chunk of chunks) {
    buffer += chunk;
    const lines = buffer.split('\n');
    // The last line may be incomplete; it waits for the next chunk.
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      // SSE blank separators, comments and non-data fields carry no reply text.
      if (!trimmed.startsWith('data: ')) continue;
      const data = trimmed.slice('data: '.length);
      if (data === DONE_FRAME) return { kind: 'answered' };
      const delta = readDelta(data);
      if (delta === null) {
        serviceLog.error('Assistant stream frame is invalid', {
          ...scope,
          reason: 'stream_frame_invalid',
          frame: data.slice(0, LOGGED_FRAME_LENGTH),
        });
        return { kind: 'failed', failure: STREAM_CUT };
      }
      if (delta.length > 0) onDelta(delta);
    }
  }
  serviceLog.error('Assistant stream ended before [DONE]', {
    ...scope,
    reason: 'stream_interrupted',
    pending: buffer.slice(0, LOGGED_FRAME_LENGTH),
  });
  return { kind: 'failed', failure: STREAM_CUT };
}

function classifyHttpFailure(error: ApiError, scope: AssistantAskScope): AssistantAskOutcome {
  const fields = { ...scope, status: error.status, reason: error.reason };
  // requireAuth's 401 survived the refresh retry: the session is gone.
  if (error.status === 401) {
    serviceLog.warn('Assistant ask unauthorized', fields);
    return {
      kind: 'failed',
      failure: { tone: 'error', title: SEND_FAILED, message: SESSION_EXPIRED },
    };
  }
  const { reason } = error;
  if (reason !== null && isAssistantFailureReason(reason)) {
    const failure = ROUTE_FAILURES[reason];
    if (failure.tone === 'notice') serviceLog.warn('Assistant ask refused', fields);
    else serviceLog.error('Assistant ask failed', fields);
    return { kind: 'failed', failure };
  }
  // A body the route itself never answers: jsonBody's VALIDATION_ERROR (the client sent what the
  // schema rejects), the Worker's 404 (route not deployed), or a non-JSON body (an edge 502 page,
  // which ApiClient reads as SERVER_ERROR with no body).
  const detail = validationDetailSchema.safeParse(error.body);
  serviceLog.error(
    'Assistant ask failed with an unexpected response',
    {
      ...fields,
      reason: error.body === null ? 'response_invalid' : reason,
      detail: detail.success ? detail.data.detail : null,
    },
    error,
  );
  return { kind: 'failed', failure: UNAVAILABLE };
}

/** The one mapping from a request failure to what the player sees, with its log line. */
function classifyFailure(error: ApiError, scope: AssistantAskScope): AssistantAskOutcome {
  const fields = { ...scope, status: error.status };
  switch (error.kind) {
    case 'aborted':
      return { kind: 'cancelled' };
    case 'timeout':
      serviceLog.warn('Assistant request timed out', { ...fields, reason: 'timeout' });
      return {
        kind: 'failed',
        failure: { tone: 'error', title: SEND_FAILED, message: 'AI 响应超时，请稍后重试' },
      };
    case 'network':
      // A status means the reply had started: the connection broke mid-stream.
      if (error.status !== null) {
        serviceLog.warn(
          'Assistant stream broke',
          { ...fields, reason: 'stream_interrupted' },
          error,
        );
        return { kind: 'failed', failure: STREAM_CUT };
      }
      serviceLog.warn(
        'Assistant request failed (network)',
        { ...fields, reason: 'network' },
        error,
      );
      return {
        kind: 'failed',
        failure: { tone: 'error', title: SEND_FAILED, message: NETWORK_ERROR },
      };
    case 'contract':
      serviceLog.error(
        'Assistant reply is not an event stream',
        { ...fields, reason: 'response_invalid', body: describeValue(error.body) },
        error,
      );
      return { kind: 'failed', failure: UNAVAILABLE };
    case 'http':
      return classifyHttpFailure(error, scope);
  }
}

/**
 * Asks once and streams the reply text into `onDelta`. Resolves with how the ask ended; only a
 * programming error rejects.
 */
export async function askAssistant(
  scope: AssistantAskScope,
  body: AssistantRequestBody,
  signal: AbortSignal,
  onDelta: (text: string) => void,
): Promise<AssistantAskOutcome> {
  if (body.history.length > ASSISTANT_MAX_HISTORY_MESSAGES) {
    throw new Error('[FAIL-FAST] Assistant history exceeds the shared limit');
  }
  try {
    return await assistantTransport.stream({
      method: 'POST',
      path: assistantRoutePath(scope.gameType),
      auth: 'required',
      idempotent: false,
      body: { context: body.context, history: body.history, ask: body.ask },
      timeoutMs: REQUEST_TIMEOUT_MS,
      signal,
      consume: (chunks) => consumeReply(chunks, scope, onDelta),
    });
  } catch (error) {
    if (error instanceof ApiError) return classifyFailure(error, scope);
    throw error;
  }
}
