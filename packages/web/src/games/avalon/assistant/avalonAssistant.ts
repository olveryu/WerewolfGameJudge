/**
 * Avalon's assistant content. The context is the viewer's own view model at the viewer's own
 * seat (a host who took a bot over still asks as themself): night knowledge only during that
 * night step, a lady result only for its holder.
 */

import {
  type AvalonAssistantContext,
  type AvalonState,
  buildAvalonAssistantContext,
  getAvalonUserSeat,
  getAvalonViewModel,
} from '@game-judge/game-engine/games/avalon/public';

import type { GameAssistant } from '@/features/assistant/model/GameAssistant';

import { generateAvalonQuickQuestions } from './quickQuestions';

function buildContext(state: AvalonState, userId: string): AvalonAssistantContext | null {
  const seat = getAvalonUserSeat(state, userId);
  return seat === null ? null : buildAvalonAssistantContext(getAvalonViewModel(state, seat));
}

export const avalonAssistant: GameAssistant<AvalonState, AvalonAssistantContext> = {
  title: '阿瓦隆助手',
  greeting: '可以问我规则、组队和投票的思路等',
  buildContext,
  quickQuestions: (state, userId) => {
    const context = buildContext(state, userId);
    if (context === null) throw new Error('[FAIL-FAST] Avalon quick questions need a seat');
    return generateAvalonQuickQuestions(context);
  },
  // The bubble pulses once roles are dealt.
  shouldPulse: (state) => state.phase.kind !== 'lobby',
};
