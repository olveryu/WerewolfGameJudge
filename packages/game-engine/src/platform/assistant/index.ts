/**
 * Assistant request envelope shared by every game that declares an assistant.
 *
 * The client sends structured data only — the viewer's own context, the recent history and the
 * current ask — and the Worker builds every prompt (OWASP LLMSVS 5.1/5.2). The history never
 * carries a `system` role. Web builds the body and the Worker validates it with these schemas.
 */

import { z } from 'zod';

import type { GameType } from '../protocol/gameTypes';

/** Previous messages sent with an ask (three rounds of user + assistant). */
export const ASSISTANT_MAX_HISTORY_MESSAGES = 6;
/** Longest chat message a player can type (the input's `maxLength`). */
export const ASSISTANT_MAX_CHAT_TEXT_LENGTH = 500;
/** Longest history entry: an earlier reply, bounded by the largest reply budget. */
export const ASSISTANT_MAX_HISTORY_CONTENT_LENGTH = 8000;

export const assistantHistoryMessageSchema = z.strictObject({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(ASSISTANT_MAX_HISTORY_CONTENT_LENGTH),
});
export type AssistantHistoryMessage = z.infer<typeof assistantHistoryMessageSchema>;

/** The ask every assistant accepts: what the player typed or tapped. */
export const assistantChatAskSchema = z.strictObject({
  kind: z.literal('chat'),
  text: z.string().min(1).max(ASSISTANT_MAX_CHAT_TEXT_LENGTH),
});
export type AssistantChatAsk = z.infer<typeof assistantChatAskSchema>;

/** One game's request body: its context schema plus the asks it accepts. */
export function createAssistantRequestSchema<
  TContext extends z.ZodType,
  TAsk extends z.ZodType<{ readonly kind: string }>,
>(context: TContext, ask: TAsk) {
  return z.strictObject({
    context,
    history: z.array(assistantHistoryMessageSchema).max(ASSISTANT_MAX_HISTORY_MESSAGES),
    ask,
  });
}

export interface AssistantRequest<TContext, TAsk extends { readonly kind: string }> {
  readonly context: TContext;
  readonly history: readonly AssistantHistoryMessage[];
  readonly ask: TAsk;
}

/** The game-owned assistant route; the registry declares it and the Worker serves it. */
export function getAssistantRoutePath<TGameType extends GameType>(
  gameType: TGameType,
): `/api/games/${TGameType}/assistant` {
  return `/api/games/${gameType}/assistant`;
}
