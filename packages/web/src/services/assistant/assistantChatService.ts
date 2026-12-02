/**
 * Assistant chat service: posts one structured ask to the game's assistant route on the API Worker
 * and streams the reply (OpenAI-compatible SSE from Gemini).
 *
 * The client sends the viewer's context, the recent history and the ask; the Worker builds every
 * prompt. This module never sees a system prompt, an API key or game state.
 */

import { GAME_REGISTRY } from '@game-judge/game-engine/games/registry';
import {
  ASSISTANT_MAX_HISTORY_MESSAGES,
  type AssistantHistoryMessage,
  getAssistantRoutePath,
} from '@game-judge/game-engine/platform/assistant';
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { z } from 'zod';

import { API_BASE_URL } from '@/config/api';
import { NETWORK_ERROR } from '@/config/errorMessages';
import { apiClient } from '@/platform/http/client';
import { composeAbortSignals, createTimeoutSignal } from '@/utils/abortSignal';
import { log } from '@/utils/logger';

const serviceLog = log.extend('Assistant');

const REQUEST_TIMEOUT_MS = 30_000;
const LOGGED_FRAME_LENGTH = 200;

/** Where a game's assistant lives; a game without the declared route cannot ask. */
export function assistantEndpoint(gameType: GameType): string {
  const path = getAssistantRoutePath(gameType);
  const declared: readonly string[] = GAME_REGISTRY[gameType].httpRoutes;
  if (!declared.includes(path)) {
    throw new Error(`[FAIL-FAST] ${gameType} declares no assistant route`);
  }
  return `${API_BASE_URL}${path}`;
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

export type AssistantStreamChunk =
  | { readonly type: 'delta'; readonly content: string }
  | { readonly type: 'done' }
  | { readonly type: 'failed'; readonly failure: AssistantFailure };

const failureBodySchema = z.strictObject({ success: z.literal(false), reason: z.string() });

const SEND_FAILED = '发送失败';
const UNAVAILABLE_MESSAGE = 'AI 服务暂时不可用，请稍后重试';

/** The reasons the Worker answers with (`platform/ai/assistantRoute.ts`, `http/rateLimit.ts`). */
const FAILURES: Readonly<Record<string, AssistantFailure>> = {
  RATE_LIMITED: { tone: 'notice', title: '问得太快了', message: '稍等一会儿再问' },
  QUOTA_EXHAUSTED: { tone: 'notice', title: '今天的额度用完了', message: '明天再来问吧' },
  AI_UNAVAILABLE: { tone: 'error', title: SEND_FAILED, message: UNAVAILABLE_MESSAGE },
};
const GENERIC_FAILURE: AssistantFailure = {
  tone: 'error',
  title: SEND_FAILED,
  message: UNAVAILABLE_MESSAGE,
};

/** One SSE data frame of the OpenAI-compatible stream (external provider payload). */
const streamFrameSchema = z.object({
  choices: z.array(z.object({ delta: z.object({ content: z.string().optional() }) })),
});

/** A frame the stream cannot be read past: the reply is cut off. */
export class AssistantStreamError extends Error {
  override readonly name = 'AssistantStreamError';
}

async function readFailure(
  response: Response,
  scope: AssistantAskScope,
): Promise<AssistantFailure> {
  const parsed = failureBodySchema.safeParse(await response.json());
  if (!parsed.success) {
    serviceLog.error('Assistant failure body carries no reason', {
      ...scope,
      reason: 'response_invalid',
      status: response.status,
    });
    return GENERIC_FAILURE;
  }
  const { reason } = parsed.data;
  const failure = FAILURES[reason];
  if (failure === undefined) {
    serviceLog.error('Assistant request failed', { ...scope, reason, status: response.status });
    return GENERIC_FAILURE;
  }
  serviceLog.warn('Assistant request refused', { ...scope, reason, status: response.status });
  return failure;
}

function readDelta(data: string, scope: AssistantAskScope): string {
  const frame = (() => {
    try {
      return streamFrameSchema.safeParse(JSON.parse(data));
    } catch (error) {
      if (error instanceof SyntaxError) return null;
      throw error;
    }
  })();
  if (frame === null || !frame.success) {
    serviceLog.error('Assistant stream frame is invalid', {
      ...scope,
      reason: 'stream_frame_invalid',
      frame: data.slice(0, LOGGED_FRAME_LENGTH),
    });
    throw new AssistantStreamError('Assistant stream frame is invalid');
  }
  return frame.data.choices.map((choice) => choice.delta.content ?? '').join('');
}

/**
 * Streams the reply to one ask. Callers consume with `for await`; an abort from `signal`
 * propagates as an `AbortError`, an unreadable frame as `AssistantStreamError`.
 */
export async function* streamAssistantReply(
  scope: AssistantAskScope,
  body: AssistantRequestBody,
  signal: AbortSignal,
): AsyncGenerator<AssistantStreamChunk> {
  if (body.history.length > ASSISTANT_MAX_HISTORY_MESSAGES) {
    throw new Error('[FAIL-FAST] Assistant history exceeds the shared limit');
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  // A stream cannot be replayed after a 401 refresh, so it sends the current token as-is.
  const token = apiClient.currentAccessToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const signalComposition = composeAbortSignals([signal, createTimeoutSignal(REQUEST_TIMEOUT_MS)]);
  let response: Response;
  try {
    response = await fetch(assistantEndpoint(scope.gameType), {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: signalComposition.signal,
    });
  } catch (error) {
    signalComposition.dispose();
    if (error instanceof Error && error.name === 'AbortError') throw error;
    if (error instanceof Error && error.name === 'TimeoutError') {
      serviceLog.warn('Assistant request timed out', { ...scope, reason: 'timeout' });
      yield {
        type: 'failed',
        failure: { tone: 'error', title: SEND_FAILED, message: 'AI 响应超时，请稍后重试' },
      };
      return;
    }
    serviceLog.warn('Assistant request failed (network)', { ...scope, reason: 'network' }, error);
    yield {
      type: 'failed',
      failure: { tone: 'error', title: SEND_FAILED, message: NETWORK_ERROR },
    };
    return;
  }

  if (!response.ok) {
    try {
      yield { type: 'failed', failure: await readFailure(response, scope) };
    } finally {
      signalComposition.dispose();
    }
    return;
  }

  if (response.body === null) {
    signalComposition.dispose();
    throw new Error('[FAIL-FAST] Assistant stream response has no body');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      // The last line may be incomplete; it waits for the next chunk.
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        // SSE blank separators, comments and non-data fields carry no reply text.
        if (trimmed.length === 0 || !trimmed.startsWith('data: ')) continue;
        const data = trimmed.slice('data: '.length);
        if (data === '[DONE]') {
          yield { type: 'done' };
          return;
        }
        const delta = readDelta(data, scope);
        if (delta.length > 0) yield { type: 'delta', content: delta };
      }
    }
  } finally {
    reader.releaseLock();
    signalComposition.dispose();
  }
  yield { type: 'done' };
}
