/**
 * What a game supplies to the shared assistant: content only (title, greeting, the viewer's
 * context, quick questions, when to pulse). The mechanism (bubble, window, messages, the request)
 * is shared and never forks per game.
 *
 * Declared through `defineClientGameModule`'s `assistant`; a game without it has no assistant,
 * a game with it fills every member. Every function reads only the viewer's own view model at
 * the viewer's own seat: nothing the viewer cannot see enters.
 */

import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

/**
 * Longest quick question, in characters. A quick question is a suggestion `Chip`, two to a line,
 * that ends a longer label in an ellipsis (docs/DESIGN.md 按键); at the 390px phone width the
 * window's chip shows nine CJK characters in full and cuts the tenth (measured on the visual-390
 * project, 2026-12-02). At 360px a chip shows fewer, so a nine-character question is cut there;
 * a tap still sends it in full and the chat shows it whole (known limit of the shared one-line
 * chip, not overridden here).
 *
 * Pinned only for Avalon and Secret Hitler, by their quick-question contracts through
 * `test-utils/assistantQuickQuestions`. Werewolf's pool is main's and is not held to it yet:
 * 68 of its 518 questions are longer, and shortening them is the user's call (PR #544).
 */
export const ASSISTANT_QUICK_QUESTION_MAX_LENGTH = 9;

export interface GameAssistant<TState extends BaseGameState<string>, TContext> {
  /** The window title, e.g. 阿瓦隆助手. */
  readonly title: string;
  /** The empty conversation's line under「你好！我是{title}」. */
  readonly greeting: string;
  /** Whether the viewer holds a seat; the bubble shows only while they do. */
  readonly isSeated: (state: TState, userId: string) => boolean;
  /**
   * The seated viewer's context for the Worker (the engine's `build<Game>AssistantContext` over
   * the viewer's own view model). Read only while `isSeated`; an unseated viewer fails fast.
   */
  readonly buildContext: (state: TState, userId: string) => TContext;
  /**
   * Quick questions for the current situation (at most six are shown). Each should fit
   * `ASSISTANT_QUICK_QUESTION_MAX_LENGTH` to read whole on its chip; see that constant for
   * which games are pinned to it.
   */
  readonly quickQuestions: (state: TState, userId: string) => readonly string[];
  /** Optional illustrations keyed by the same authored questions used by the submit keys. */
  readonly questionArt?: ReadonlyMap<string, string>;
  /** The bubble pulses when this turns from false to true. */
  readonly shouldPulse: (state: TState) => boolean;
}
