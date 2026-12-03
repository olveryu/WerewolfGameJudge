/** 工具箱事件应用；规则判断在 decide 中完成，这里只做状态转换。 */

import type { ToolboxActivePhase, ToolboxState } from '../state/types';
import type { ToolboxEvent } from './decision';
import { createToolboxDiceCup } from './dice';

function requireActive(state: ToolboxState, eventType: string): ToolboxActivePhase {
  if (state.phase.kind !== 'active') {
    throw new Error(`[FAIL-FAST] ${eventType} requires an active toolbox session`);
  }
  return state.phase;
}

function requirePreparingSeats(state: ToolboxState, eventType: string): readonly string[] {
  if (state.phase.kind !== 'preparing') {
    throw new Error(`[FAIL-FAST] ${eventType} requires the preparing phase`);
  }
  return state.phase.seatedUserIds;
}

export function evolveToolboxState(state: ToolboxState, event: ToolboxEvent): ToolboxState {
  switch (event.type) {
    case 'toolbox.member.joined': {
      const phase =
        state.phase.kind === 'preparing' && !state.phase.seatedUserIds.includes(event.userId)
          ? { ...state.phase, seatedUserIds: [...state.phase.seatedUserIds, event.userId] }
          : state.phase;
      const dice =
        state.dice !== null && !state.dice.cups.some((entry) => entry.userId === event.userId)
          ? {
              ...state.dice,
              cups: [...state.dice.cups, { userId: event.userId, cup: createToolboxDiceCup() }],
            }
          : state.dice;
      return {
        ...state,
        memberUserIds: [...state.memberUserIds, event.userId],
        profiles: [
          ...state.profiles.filter((entry) => entry.userId !== event.userId),
          { userId: event.userId, profile: event.profile },
        ],
        phase,
        dice,
      };
    }
    case 'toolbox.member.profileChanged':
      return {
        ...state,
        profiles: state.profiles.map((entry) =>
          entry.userId === event.userId ? { userId: entry.userId, profile: event.profile } : entry,
        ),
      };
    case 'toolbox.member.left': {
      const seated =
        state.phase.kind === 'preparing'
          ? state.phase.seatedUserIds
          : state.phase.participantUserIds;
      return {
        ...state,
        memberUserIds: state.memberUserIds.filter((userId) => userId !== event.userId),
        profiles: seated.includes(event.userId)
          ? state.profiles
          : state.profiles.filter((entry) => entry.userId !== event.userId),
      };
    }
    case 'toolbox.seat.taken':
      return {
        ...state,
        phase: {
          kind: 'preparing',
          seatedUserIds: [...requirePreparingSeats(state, event.type), event.userId],
        },
      };
    case 'toolbox.seat.released':
      return {
        ...state,
        profiles: state.memberUserIds.includes(event.userId)
          ? state.profiles
          : state.profiles.filter((entry) => entry.userId !== event.userId),
        phase: {
          kind: 'preparing',
          seatedUserIds: requirePreparingSeats(state, event.type).filter(
            (userId) => userId !== event.userId,
          ),
        },
      };
    case 'toolbox.seats.cleared':
      requirePreparingSeats(state, event.type);
      return {
        ...state,
        profiles: state.profiles.filter((entry) => state.memberUserIds.includes(entry.userId)),
        phase: { kind: 'preparing', seatedUserIds: [] },
      };
    case 'toolbox.config.updated':
      return { ...state, config: event.config, configVersion: state.configVersion + 1 };
    case 'toolbox.dice.enabled':
      return { ...state, diceSequence: state.diceSequence + 1, dice: event.dice };
    case 'toolbox.dice.disabled':
      return { ...state, dice: null };
    case 'toolbox.session.began':
      requirePreparingSeats(state, event.type);
      return {
        ...state,
        sessionSequence: state.sessionSequence + 1,
        phase: {
          kind: 'active',
          sessionId: event.sessionId,
          participantUserIds: event.participantUserIds,
          identity: event.identity,
        },
      };
    case 'toolbox.session.ended': {
      const { participantUserIds } = requireActive(state, event.type);
      return {
        ...state,
        phase: {
          kind: 'preparing',
          seatedUserIds: participantUserIds,
        },
      };
    }
    case 'toolbox.dice.cupChanged': {
      if (state.dice === null) throw new Error('[FAIL-FAST] dice event without dice tool');
      return {
        ...state,
        dice: {
          ...state.dice,
          cups: state.dice.cups.map((entry) =>
            entry.userId === event.userId ? { userId: entry.userId, cup: event.cup } : entry,
          ),
        },
      };
    }
  }
}
