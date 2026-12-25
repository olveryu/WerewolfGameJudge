/**
 * What a game supplies to the shared assistant: content only (title, greeting, the viewer's
 * context, quick questions, when to pulse). The mechanism (bubble, window, messages, the request)
 * is shared and never forks per game.
 *
 * Declared through `defineClientGameModule`'s `assistant`; a game without it has no assistant,
 * a game with it fills every member. The viewer's own projection is public without a seat.
 */

import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

/**
 * Editorial limit for Avalon and Secret Hitler. The shared layout wraps the full text,
 * including Werewolf's longer questions, before the viewer chooses what to send.
 */
export const ASSISTANT_QUICK_QUESTION_MAX_LENGTH = 9;

/** An illustrated prompt keeps its artwork with the question, independent of wording. */
export interface IllustratedQuestion {
  readonly id: string;
  readonly text: string;
  readonly art: string;
}

/** Keep the artwork on the prompt when pools are mixed or shuffled. */
export function question(id: string, text: string, art: string): IllustratedQuestion {
  return { id, text, art };
}

export interface GameAssistant<TState extends BaseGameState<string>, TContext> {
  /** The window title, e.g. 阿瓦隆助手. */
  readonly title: string;
  /** Guidance displayed beside the cover before the first message. */
  readonly greeting: string;
  /** Public stage only. Never include the acting seat, a secret step or a role. */
  readonly phaseLabel: (state: TState) => string;
  /** Selects the conversation scope, not whether the bubble is visible. */
  readonly isSeated: (state: TState, userId: string) => boolean;
  /**
   * The viewer's context for the Worker (the engine's `build<Game>AssistantContext` over
   * the viewer's own view model). Never use a controlled seat for an unseated host.
   */
  readonly buildContext: (state: TState, userId: string) => TContext;
  /**
   * Quick questions for the current situation (at most six are shown). Each should fit
   * `ASSISTANT_QUICK_QUESTION_MAX_LENGTH` to read whole on its chip; see that constant for
   * which games are pinned to it.
   */
  readonly quickQuestions: (state: TState, userId: string) => readonly IllustratedQuestion[];
  /** The bubble pulses when this turns from false to true. */
  readonly shouldPulse: (state: TState) => boolean;
}
