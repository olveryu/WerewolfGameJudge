/**
 * Avalon's assistant content. The context is the viewer's own view model at the viewer's own
 * seat (a host who took a bot over still asks as themself): night knowledge only during that
 * night step, a lady result only for its holder.
 */

import {
  type AvalonAssistantContext,
  type AvalonView,
  buildAvalonAssistantContext,
  getAvalonUserSeat,
} from '@game-judge/game-engine/games/avalon/public';

import type { GameAssistant } from '@/features/assistant/model/GameAssistant';

import { AVALON_PHASE_LABELS } from '../room/avalonStatusContext';
import { generateAvalonQuickQuestions } from './quickQuestions';

function buildContext(state: AvalonView, userId: string): AvalonAssistantContext {
  const seat = getAvalonUserSeat(state, userId);
  if (seat === null || seat !== state.mySeat)
    throw new Error('[FAIL-FAST] Avalon assistant context needs a seat');
  return buildAvalonAssistantContext(state);
}

export const avalonAssistant: GameAssistant<AvalonView, AvalonAssistantContext> = {
  title: '阿瓦隆助手',
  greeting: '可以问我规则、组队和投票的思路等',
  phaseLabel: (state) => AVALON_PHASE_LABELS[state.phase],
  isSeated: (state, userId) =>
    state.mySeat !== null && getAvalonUserSeat(state, userId) === state.mySeat,
  buildContext,
  quickQuestions: (state, userId) => generateAvalonQuickQuestions(buildContext(state, userId)),
  // The bubble pulses once roles are dealt.
  shouldPulse: (state) => state.phase !== 'lobby',
};
