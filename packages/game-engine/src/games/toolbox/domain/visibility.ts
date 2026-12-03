/**
 * 工具箱隐私边界：把权威状态投影成某个用户可见的视图。
 * 所有对外读取（HTTP 回执、WS 回执、同步、广播）都必须经过这里。
 */

import type { ToolboxActivePhase, ToolboxState } from '../state/types';
import type { ToolboxParticipationView, ToolboxPhaseView, ToolboxView } from '../state/view';

function findOwnHand(phase: ToolboxActivePhase, userId: string) {
  const hand = phase.identity.hands.find((candidate) => candidate.userId === userId);
  if (hand === undefined) {
    throw new Error(`Toolbox invariant broken: participant ${userId} has no identity hand`);
  }
  return hand.identityIndexes;
}

function projectPhase(state: ToolboxState, userId: string): ToolboxPhaseView {
  const { phase } = state;
  if (phase.kind === 'preparing') {
    return {
      kind: 'preparing',
      seatedCount: phase.seatedUserIds.length,
      isViewerSeated: phase.seatedUserIds.includes(userId),
    };
  }
  const identity = {
    config: phase.identity.config,
    remainingTotal: phase.identity.remaining.reduce((sum, count) => sum + count, 0),
  };
  const participation: ToolboxParticipationView = phase.participantUserIds.includes(userId)
    ? { kind: 'participant', hand: findOwnHand(phase, userId) }
    : { kind: 'spectator' };
  return {
    kind: 'active',
    sessionId: phase.sessionId,
    participantCount: phase.participantUserIds.length,
    identity,
    participation,
  };
}

/** 按用户投影权威状态；只含公开配置、计数和该用户本人的骰盅与手牌。 */
export function projectToolboxStateForUser(state: ToolboxState, userId: string): ToolboxView {
  const seated =
    state.phase.kind === 'preparing' ? state.phase.seatedUserIds : state.phase.participantUserIds;
  const memberIds = new Set(state.memberUserIds);
  const seatedIds = new Set(seated);
  const profiles = new Map(state.profiles.map((entry) => [entry.userId, entry]));
  const rosterIds = [...state.memberUserIds, ...seated.filter((id) => !memberIds.has(id))];
  const isViewerMember = memberIds.has(userId);
  const ownCup = state.dice?.cups.find((entry) => entry.userId === userId);
  if (state.dice !== null && isViewerMember && ownCup === undefined)
    throw new Error('Toolbox invariant broken: member has no dice cup');
  return {
    gameType: state.gameType,
    roomCode: state.roomCode,
    hostUserId: state.hostUserId,
    viewerUserId: userId,
    isViewerMember,
    memberCount: state.memberUserIds.length,
    roster: rosterIds.map((id) => {
      const entry = profiles.get(id);
      if (entry === undefined)
        throw new Error('Toolbox invariant broken: roster profile is missing');
      return { userId: id, isSeated: seatedIds.has(id), profile: entry.profile };
    }),
    config: state.config,
    configVersion: state.configVersion,
    dice:
      state.dice !== null && isViewerMember && ownCup !== undefined
        ? { instanceId: state.dice.instanceId, cup: ownCup.cup }
        : null,
    phase: projectPhase(state, userId),
  };
}
