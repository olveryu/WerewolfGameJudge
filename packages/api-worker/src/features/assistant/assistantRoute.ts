/**
 * Shared factory for the game-owned assistant routes (`/api/games/<game>/assistant`), backed
 * exclusively by Gemini.
 *
 * A game passes its request schema (context + asks, from the engine) and its prompt functions; the
 * factory owns authentication, the per-user rate limit, the upstream call (15s timeout, one retry
 * after a 503), usage metering and error mapping. The client sends structured data only: the
 * Worker builds the system prompt and the user turn, and the history never carries a `system` role.
 *
 * @throws 401 — requireAuth failed
 * @throws 400 — zod validation failed or Gemini rejected the request
 * @returns 429 `RATE_LIMITED` past the per-user budget, 429 `QUOTA_EXHAUSTED` when the Gemini
 * quota is exhausted, 503 `AI_UNAVAILABLE` when Gemini is unavailable.
 */

import {
  type AssistantFailureReason,
  type AssistantRequest,
  getAssistantRoutePath,
} from '@game-judge/game-engine/platform/assistant';
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';
import { Hono } from 'hono';
import type { z } from 'zod';

import type { AppEnv } from '../../env';
import { AiProviderError } from '../../platform/ai/aiError';
import { requestGemini } from '../../platform/ai/geminiRequest';
import { jsonBody } from '../../platform/http/jsonBody';
import { REASON_RATE_LIMITED, takeRateLimitToken } from '../../platform/http/rateLimit';
import { readCloudflareRequestMetadata } from '../../platform/http/requestMetadata';
import { createLogger } from '../../platform/observability/logger';
import { requireAuth } from '../auth/tokenAuth';

const log = createLogger('assistant');

const GEMINI_OPENAI_BASE = 'https://generativelanguage.googleapis.com/v1beta/openai';
const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_TIMEOUT_MS = 15_000;
const GEMINI_TEMPERATURE = 0.7;

/** Reply budget for a free chat ask; a game's longer asks set their own in `buildTurn`. */
export const ASSISTANT_CHAT_MAX_TOKENS = 2048;

/** A viewer without a seat has no identity, even if they host the room. */
export function assistantViewerLine(seat: number | null): string {
  return seat === null
    ? '- 未入座，仅根据规则和公开局面回答，不要假定提问者的座位、身份或私密信息。'
    : `- 我的座位: ${formatSeat(seat)}`;
}

/** The one failure body an assistant route answers with (besides the platform's 401/400/404). */
function failureBody(reason: AssistantFailureReason) {
  return { success: false, reason } as const;
}

/** The user turn the Worker builds from one ask, and the reply budget for it. */
export interface AssistantTurn {
  readonly text: string;
  readonly maxTokens: number;
}

export interface AssistantRouteDefinition<
  TGameType extends GameType,
  TContext,
  TAsk extends { readonly kind: string },
> {
  readonly gameType: TGameType;
  readonly requestSchema: z.ZodType<AssistantRequest<TContext, TAsk>>;
  /** The game's rules prompt plus the rendered viewer context. */
  readonly buildSystemPrompt: (context: TContext) => string;
  readonly buildTurn: (ask: TAsk) => AssistantTurn;
}

/** One game's assistant route, ready for its Worker module's `httpRoutes`. */
export function createAssistantRoute<
  TGameType extends GameType,
  TContext,
  TAsk extends { readonly kind: string },
>(definition: AssistantRouteDefinition<TGameType, TContext, TAsk>) {
  const { gameType } = definition;
  const path = getAssistantRoutePath(gameType);

  const router = new Hono<AppEnv>();
  router.post(
    '/',
    requireAuth,
    async (c, next) => {
      if (!(await takeRateLimitToken(c.env.AI_ASSISTANT_LIMITER, c.var.userId))) {
        log.warn('Assistant ask refused by the rate limit', {
          gameType,
          userId: c.var.userId,
          reason: REASON_RATE_LIMITED,
        });
        return c.json(failureBody(REASON_RATE_LIMITED), 429);
      }
      await next();
    },
    jsonBody(definition.requestSchema),
    async (c) => {
      const env = c.env;
      const request = c.req.valid('json');
      const startTime = Date.now();
      const userId = c.var.userId;
      const country = readCloudflareRequestMetadata(c.req.raw).country ?? 'unknown';

      /** Fire-and-forget: one AI_USAGE data point (blob6 is the game). */
      const writeUsage = (status: 'ok' | 'error') => {
        env.AI_USAGE.writeDataPoint({
          indexes: [userId],
          blobs: [userId, GEMINI_MODEL, 'gemini', country, status, gameType],
          doubles: [Date.now() - startTime],
        });
      };

      const turn = definition.buildTurn(request.ask);
      const messages = [
        { role: 'system', content: definition.buildSystemPrompt(request.context) },
        ...request.history,
        { role: 'user', content: turn.text },
      ];
      const geminiBody = JSON.stringify({
        messages,
        model: GEMINI_MODEL,
        stream: true,
        temperature: GEMINI_TEMPERATURE,
        max_tokens: turn.maxTokens,
      });

      const maxAttempts = 2; // 1 initial + 1 retry on 503
      const requestId = crypto.randomUUID();
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          const signal = AbortSignal.timeout(GEMINI_TIMEOUT_MS);
          const geminiResponse = await requestGemini({
            apiKey: env.GEMINI_API_KEY,
            protocol: 'openaiCompatible',
            requestBytes: new TextEncoder().encode(geminiBody).byteLength,
            context: {
              game: gameType,
              model: GEMINI_MODEL,
              operation: 'chat',
              attempt: attempt + 1,
              requestId,
            },
            signal,
            privateValues: [env.GEMINI_API_KEY, messages],
            shouldRetry: (status) => status === 503 && attempt === 0,
            request: () =>
              fetch(`${GEMINI_OPENAI_BASE}/chat/completions`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${env.GEMINI_API_KEY}`,
                },
                body: geminiBody,
                signal,
              }),
            // A 200 response starts forwarding; it does not attest that an SSE stream completed.
            parseResponse: (response) => Promise.resolve(response),
          });

          writeUsage('ok');
          return new Response(geminiResponse.body, {
            headers: {
              'Content-Type': 'text/event-stream',
              'Cache-Control': 'no-cache',
            },
          });
        } catch (error) {
          const status = error instanceof AiProviderError ? error.diagnostic.httpStatus : undefined;
          if (status === 503 && attempt === 0) continue;
          writeUsage('error');
          if (status === 429) {
            return c.json(failureBody('QUOTA_EXHAUSTED'), 429);
          }
          if (status === undefined || status >= 500) {
            if (!(error instanceof AiProviderError))
              log.error('Unexpected Gemini request error', {
                gameType,
                model: GEMINI_MODEL,
                requestId,
                attempt: attempt + 1,
                errorType: error instanceof Error ? error.constructor.name : typeof error,
              });
            return c.json(failureBody('AI_UNAVAILABLE'), 503);
          }
          return c.json(failureBody('GEMINI_REQUEST_REJECTED'), 400);
        }
      }

      throw new Error('[FAIL-FAST] Gemini retry loop exited without a response');
    },
  );
  return { path, router };
}
