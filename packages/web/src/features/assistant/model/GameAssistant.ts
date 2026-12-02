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

export interface GameAssistant<TState extends BaseGameState<string>, TContext> {
  /** The window title, e.g. 阿瓦隆助手. */
  readonly title: string;
  /** The empty conversation's line under「你好！我是{title}」. */
  readonly greeting: string;
  /**
   * The viewer's context for the Worker (the engine's `build<Game>AssistantContext` over the
   * viewer's own view model). Null while the viewer has no seat: then no bubble shows.
   */
  readonly buildContext: (state: TState, userId: string) => TContext | null;
  /** Quick questions for the current situation (at most six are shown). */
  readonly quickQuestions: (state: TState, userId: string) => readonly string[];
  /** The bubble pulses when this turns from false to true. */
  readonly shouldPulse: (state: TState) => boolean;
}
