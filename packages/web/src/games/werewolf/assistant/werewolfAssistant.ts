/**
 * Werewolf's assistant content and its two outside entry points (ask about a role, analyse the
 * notepad). Everything reads the viewer's own view model at the viewer's own seat (a host who
 * took a bot over still asks as themself), so the assistant knows only what the viewer knows.
 */

import {
  buildWerewolfAssistantContext,
  GameStatus,
  getRoleCard,
  getWerewolfUserSeat,
  readWerewolfView,
  type RoleId,
  type WerewolfAssistantAsk,
  type WerewolfAssistantContext,
  type WerewolfView,
  type WerewolfViewModel,
} from '@game-judge/game-engine/games/werewolf/public';

import type { GameAssistant } from '@/features/assistant/model/GameAssistant';
import { confirmAction } from '@/features/room/confirm';
import { requestAssistantAsk } from '@/services/assistant/assistantBridge';

import { generateQuickQuestions } from './quickQuestions';

/** The viewer's own view model; null while the viewer has no seat. */
function viewerViewModel(state: WerewolfView, userId: string): WerewolfViewModel {
  const seat = getWerewolfUserSeat(state, userId);
  if (seat === null) throw new Error('[FAIL-FAST] Werewolf assistant needs a seated viewer');
  return readWerewolfView(state, { seat, isHost: false });
}

export const werewolfAssistant: GameAssistant<WerewolfView, WerewolfAssistantContext> = {
  title: '狼人杀助手',
  greeting: '可以问我游戏规则、策略建议等',
  isSeated: (state, userId) => getWerewolfUserSeat(state, userId) !== null,
  buildContext: (state, userId) => buildWerewolfAssistantContext(viewerViewModel(state, userId)),
  quickQuestions: (state, userId) => generateQuickQuestions(viewerViewModel(state, userId)),
  // The bubble pulses once seats are settled and roles are dealt.
  shouldPulse: (state) =>
    state.status !== GameStatus.Unseated && state.status !== GameStatus.Seated,
};

function askWerewolfAssistant(ask: WerewolfAssistantAsk, displayText: string): void {
  requestAssistantAsk('werewolf', { ask, displayText });
}

/** After the user confirms, asks the assistant for a role's play guide. */
export function askWerewolfAssistantAboutRole(roleId: RoleId, onClose: () => void): void {
  const roleName = getRoleCard(roleId).displayName;
  confirmAction({
    label: `让 AI 分析「${roleName}」的玩法`,
    onConfirm: () => {
      onClose();
      askWerewolfAssistant({ kind: 'roleIntro', roleId }, `${roleName} 攻略`);
    },
  });
}

/** After the user confirms, sends the notepad's notes for an analysis. */
export function askWerewolfAssistantToAnalyseNotes(notes: string): void {
  confirmAction({
    label: '让 AI 分析笔记',
    body: '笔记将发送给 AI。',
    onConfirm: () => {
      askWerewolfAssistant({ kind: 'notepadAnalysis', text: notes }, '分析我的笔记');
    },
  });
}
