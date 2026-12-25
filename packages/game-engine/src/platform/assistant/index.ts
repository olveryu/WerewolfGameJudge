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
/**
 * Longest history entry the Worker accepts. A reply's budget is in tokens, which bound no character
 * count, so a reply can be longer than this: the history is context for the next answer, not a
 * transcript, and `toAssistantHistory` sends each earlier message cut to this length. This bounds
 * what one ask can make the Worker forward upstream (OWASP LLM10, unbounded consumption).
 */
export const ASSISTANT_MAX_HISTORY_CONTENT_LENGTH = 8000;

/** Who said a conversation message; there is no `system` role. */
export const assistantMessageRoleSchema = z.enum(['user', 'assistant']);
/**
 * A conversation message's text, never empty: a reply still streaming is not a message until it
 * settles with text. The client's stored conversation and the history an ask sends share this.
 */
export const assistantMessageContentSchema = z.string().min(1);

export const assistantHistoryMessageSchema = z.strictObject({
  role: assistantMessageRoleSchema,
  content: assistantMessageContentSchema.max(ASSISTANT_MAX_HISTORY_CONTENT_LENGTH),
});
export type AssistantHistoryMessage = z.infer<typeof assistantHistoryMessageSchema>;

/**
 * The history one ask sends: the most recent messages, each cut to the length the Worker accepts.
 * The client builds it only here, so an earlier reply of any length never invalidates the next ask.
 */
export function toAssistantHistory(
  messages: readonly { readonly role: AssistantHistoryMessage['role']; readonly content: string }[],
): AssistantHistoryMessage[] {
  return messages.slice(-ASSISTANT_MAX_HISTORY_MESSAGES).map(({ role, content }) => {
    if (content.length === 0) {
      throw new Error('[FAIL-FAST] Assistant history message is empty');
    }
    return { role, content: content.slice(0, ASSISTANT_MAX_HISTORY_CONTENT_LENGTH) };
  });
}

/**
 * The failure reasons an assistant route answers with besides the platform's own (`requireAuth`
 * 401, `jsonBody` 400 `VALIDATION_ERROR`, the 404 for an undeclared route). The Worker answers
 * only these and the client maps every one of them.
 */
export const ASSISTANT_FAILURE_REASONS = [
  'RATE_LIMITED',
  'QUOTA_EXHAUSTED',
  'AI_UNAVAILABLE',
  'GEMINI_REQUEST_REJECTED',
] as const;
export type AssistantFailureReason = (typeof ASSISTANT_FAILURE_REASONS)[number];

export function isAssistantFailureReason(reason: string): reason is AssistantFailureReason {
  return ASSISTANT_FAILURE_REASONS.some((candidate) => candidate === reason);
}

/** The ask every assistant accepts: what the player typed or tapped. */
export const assistantChatAskSchema = z.strictObject({
  kind: z.literal('chat'),
  text: z.string().min(1).max(ASSISTANT_MAX_CHAT_TEXT_LENGTH),
});
export type AssistantChatAsk = z.infer<typeof assistantChatAskSchema>;

/** Only game-authored public labels can enter a rules assistant's system prompt. */
export function createRulesAssistantRequestSchema(
  phases: Readonly<Record<string, string>>,
  maxPlayers: number | null,
) {
  return createAssistantRequestSchema(
    z.strictObject({
      phase: z.enum(phases),
      mySeat: maxPlayers === null ? z.null() : z.int().nonnegative().lt(maxPlayers).nullable(),
    }),
    assistantChatAskSchema,
  );
}

export type RulesAssistantContext = z.infer<
  ReturnType<typeof createRulesAssistantRequestSchema>
>['context'];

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
