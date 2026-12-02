/**
 * Client-only contracts for an assistant conversation.
 *
 * A conversation holds settled messages only: what the window lists, what the store persists and
 * what the history of the next ask is cut from. A reply still streaming is a separate
 * `PendingAssistantReply` and joins the conversation only once it settles with text, so an empty
 * placeholder can never be stored or sent.
 */

import {
  assistantMessageContentSchema,
  assistantMessageRoleSchema,
} from '@game-judge/game-engine/platform/assistant';
import { z } from 'zod';

export const assistantMessageSchema = z.strictObject({
  id: z.string().min(1),
  role: assistantMessageRoleSchema,
  content: assistantMessageContentSchema,
  timestamp: z.number().int().nonnegative(),
});
export type AssistantMessage = z.infer<typeof assistantMessageSchema>;

/** The reply being streamed: shown in the window, not part of the conversation until it settles. */
export interface PendingAssistantReply {
  readonly id: string;
  /** The text shown so far (the typewriter's output); empty until the first characters show. */
  readonly content: string;
  readonly timestamp: number;
}

/**
 * The conversation with the pending reply's shown text as its last message; a reply with no text
 * yet adds nothing. The window lists this while a reply streams, and an ask that ends without an
 * answer (cancelled, or the window unmounted mid-stream) settles into it: shown text stays.
 */
export function withShownReply(
  messages: readonly AssistantMessage[],
  pending: PendingAssistantReply | null,
): AssistantMessage[] {
  if (pending === null || pending.content.length === 0) return [...messages];
  return [...messages, { ...pending, role: 'assistant' }];
}
