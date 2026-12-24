/**
 * Secret Hitler's assistant content. The context is the viewer's own view model at the viewer's
 * own seat (a host who took a bot over still asks as themself): known fascists only for whom the
 * rules show them, the policy hand only for its holder.
 */

import {
  buildSecrethitlerAssistantContext,
  getSecrethitlerUserSeat,
  getSecrethitlerViewModel,
  type SecrethitlerAssistantContext,
  type SecrethitlerState,
} from '@game-judge/game-engine/games/secrethitler/public';

import type { GameAssistant } from '@/features/assistant/model/GameAssistant';

import { SECRETHITLER_PHASE_LABELS } from '../room/secrethitlerPresentation';
import { generateSecrethitlerQuickQuestions } from './quickQuestions';

function buildContext(state: SecrethitlerState, userId: string): SecrethitlerAssistantContext {
  const seat = getSecrethitlerUserSeat(state, userId);
  return buildSecrethitlerAssistantContext(getSecrethitlerViewModel(state, seat));
}

export const secrethitlerAssistant: GameAssistant<SecrethitlerState, SecrethitlerAssistantContext> =
  {
    title: '秘密希特勒助手',
    greeting: '可以问我规则、法案和身份推理的思路等',
    phaseLabel: (state) => SECRETHITLER_PHASE_LABELS[state.phase.kind],
    isSeated: (state, userId) => getSecrethitlerUserSeat(state, userId) !== null,
    buildContext,
    quickQuestions: (state, userId) =>
      generateSecrethitlerQuickQuestions(buildContext(state, userId)),
    // The bubble pulses once identities are dealt.
    shouldPulse: (state) => state.phase.kind !== 'lobby',
  };
