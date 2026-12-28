/**
 * Undercover guidance matrix: every (phase × viewer) cell declared in
 * undercoverGuidanceMatrix.ts is held true against
 * createUndercoverPlayerActions, with states produced by the real
 * engine (the same command flow as undercoverRoomAdapter.test.ts).
 */
import {
  type UndercoverCommand,
  undercoverEngine,
  type UndercoverState,
} from '@game-judge/game-engine/games/undercover/public';

import { HOST_ACTION_KEYS } from '@/features/room/model/hostManagementActions';
import { createBotTakeoverCapability } from '@/features/room/model/RoomCapabilities';
import type { RoomViewerAudience } from '@/features/room/model/RoomViewer';
import { expectZoneHierarchy } from '@/test-utils/expectZoneHierarchy';
import { viewerFor } from '@/test-utils/roomViewer';
import { expectHostLineFollowsBeginKey } from '@/test-utils/viewingHostLine';

import { undercoverReview } from '../../review/undercoverReview';
import type { UndercoverRoundControls } from '../hooks/useUndercoverRoundControls';
import { createUndercoverPlayerActions } from '../undercoverActionModels';
import { UNDERCOVER_GUIDANCE_MATRIX } from '../undercoverGuidanceMatrix';
import {
  createUndercoverHostManagement,
  createUndercoverRoomCapabilities,
} from '../undercoverRoomAdapter';

type Phase = UndercoverState['phase'];
const PHASES: readonly Phase[] = [
  'lobby',
  'preparing',
  'preparationFailed',
  'viewing',
  'ongoing',
  'ended',
];

function dispatch(
  state: UndercoverState,
  command: UndercoverCommand,
  context: { kind: 'host' } | { kind: 'system' } | { kind: 'seat'; seat: number } = {
    kind: 'host',
  },
): UndercoverState {
  const execution = { nowMs: 1, commandId: 'start', randomSeed: 'test' };
  const decision = undercoverEngine.decide(
    state,
    command,
    context.kind === 'system'
      ? { ...execution, actor: { kind: 'system', effectId: 'selection' }, controlledSeat: null }
      : context.kind === 'seat'
        ? { ...execution, actor: { kind: 'user', userId: 'host' }, controlledSeat: context.seat }
        : { ...execution, actor: { kind: 'user', userId: 'host' }, controlledSeat: null },
  );
  if (decision.kind === 'reject') throw new Error(decision.reason);
  return undercoverEngine.normalize(decision.events.reduce(undercoverEngine.evolve, state));
}

function lobbyState(): UndercoverState {
  let state = undercoverEngine.createInitialState(
    { numberOfPlayers: 6, hasBlank: true, includesAdultWords: false },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1, commandId: 'create' },
  );
  state = dispatch(state, { type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } });
  state = dispatch(state, { type: 'room.seat.fillBots' });
  return state;
}

function preparingState(): UndercoverState {
  const state = dispatch(lobbyState(), {
    type: 'undercover.roles.assign',
    shouldAllowRepeated: false,
  });
  if (state.phase !== 'preparing') throw new Error('expected preparing');
  return state;
}

function failedState(): UndercoverState {
  const state = dispatch(
    preparingState(),
    {
      type: 'undercover.round.failPreparation',
      roundId: 'undercover-round:start',
      failureCode: 'selectionFailed',
    },
    { kind: 'system' },
  );
  if (state.phase !== 'preparationFailed') throw new Error('expected preparationFailed');
  return state;
}

function viewingState(): UndercoverState {
  const state = dispatch(
    preparingState(),
    {
      type: 'undercover.round.complete',
      roundId: 'undercover-round:start',
      wordPair: { id: 'pair', wordA: 'Milk', wordB: 'Tea' },
    },
    { kind: 'system' },
  );
  if (state.phase !== 'viewing') throw new Error('expected viewing');
  return state;
}

function ongoingState(): UndercoverState {
  let state = viewingState();
  if (state.round === null) throw new Error('expected round');
  const roundId = state.round.roundId;
  for (let seat = 0; seat < 6; seat += 1) {
    state = dispatch(
      state,
      { type: 'undercover.role.viewed', roundId },
      seat === 0 ? { kind: 'host' } : { kind: 'seat', seat },
    );
  }
  state = dispatch(state, { type: 'undercover.game.begin', roundId });
  if (state.phase !== 'ongoing') throw new Error('expected ongoing');
  return state;
}

function endedState(): UndercoverState {
  let state = ongoingState();
  // Reveal every non-civilian seat; the game ends when the last one falls.
  for (let guard = 0; guard < 6 && state.phase !== 'ended'; guard += 1) {
    if (state.round === null) throw new Error('expected round');
    const revealed = state.round.revelations.map((revelation) => revelation.seat);
    const seat = state.round.roles.findIndex(
      (role, index) => role !== 'civilian' && !revealed.includes(index),
    );
    if (seat < 0) throw new Error('no live non-civilian seat');
    state = dispatch(state, {
      type: 'undercover.round.reveal',
      revelationIndex: state.round.revelations.length,
      roundId: state.round.roundId,
      seat,
    });
  }
  if (state.phase !== 'ended') throw new Error('expected ended');
  return state;
}

function stateFor(phase: Phase): UndercoverState {
  switch (phase) {
    case 'lobby':
      return lobbyState();
    case 'preparing':
      return preparingState();
    case 'preparationFailed':
      return failedState();
    case 'viewing':
      return viewingState();
    case 'ongoing':
      return ongoingState();
    case 'ended':
      return endedState();
  }
}

function controlsFor(state: UndercoverState, viewerSeat: number | null): UndercoverRoundControls {
  // Entry state: nobody is mid-selection; in the viewing phase a seated
  // viewer who has not confirmed yet is the one the self hint addresses
  // (mirrors the hook's shouldConfirm derivation).
  const shouldConfirm =
    state.phase === 'viewing' &&
    viewerSeat !== null &&
    state.round !== null &&
    !state.round.confirmedSeats.includes(viewerSeat);
  return {
    controlledSeat: null,
    card: null,
    entrance: 'review',
    canViewCard: shouldConfirm,
    shouldConfirm,
    openCard: vi.fn(),
    closeCard: vi.fn(),
    acknowledgeKey: { onClick: vi.fn() },
    markAllBotsViewed: vi.fn(),
    begin: vi.fn(),
    isSelecting: false,
    openingKey: 'closed',
    selectedSeat: null,
    revealKey: {
      key: 'undercover-reveal',
      label: '揭晓并出局',
      action: vi.fn(async () => undefined),
    },
    selectSeat: vi.fn(),
    cancelRevelation: vi.fn(),
    start: vi.fn(),
    retry: vi.fn(),
    restart: vi.fn(),
    allowRepeated: vi.fn(),
  };
}

function bottomMessage(state: UndercoverState, audience: RoomViewerAudience): string | null {
  const viewer = viewerFor(audience, { seatedSeat: 2 });
  const review =
    undercoverReview.resolve({ state, viewer, roomCode: '1234' }).kind === 'available'
      ? { isEnabled: true as const, onPress: vi.fn() }
      : null;
  const playerActions = createUndercoverPlayerActions(
    controlsFor(state, viewer.seat),
    state,
    viewer,
    review,
  );
  expectZoneHierarchy(
    {
      gameType: 'undercover',
      phase: state.phase,
      step: null,
      playerActions,
      hostManagement: null,
    },
    `${state.phase} x ${audience}`,
  );
  return playerActions.message;
}

describe('UNDERCOVER_GUIDANCE_MATRIX', () => {
  it('covers exactly the phase union, each exempt cell with a reason', () => {
    expect(Object.keys(UNDERCOVER_GUIDANCE_MATRIX).sort()).toEqual([...PHASES].sort());
    for (const row of Object.values(UNDERCOVER_GUIDANCE_MATRIX)) {
      for (const cell of Object.values(row)) {
        if (cell.kind === 'exempt') expect(cell.reason.length).toBeGreaterThan(0);
      }
    }
  });

  it.each(PHASES)('holds every viewer cell in phase %s', (phase) => {
    const state = stateFor(phase);
    for (const viewer of ['host', 'seated', 'spectator'] as const) {
      const cell = UNDERCOVER_GUIDANCE_MATRIX[phase][viewer];
      const message = bottomMessage(state, viewer);
      if (cell.kind === 'message') {
        if (typeof message !== 'string' || message === '') {
          throw new Error(
            `${phase} x ${viewer}: declared a message cell, got ${JSON.stringify(message)}`,
          );
        }
      } else if (message !== null) {
        throw new Error(
          `${phase} x ${viewer}: declared exempt (${cell.reason}), got ${JSON.stringify(message)}`,
        );
      }
    }
  });
});

describe('viewing phase host line', () => {
  function viewedThrough(lastSeat: number): UndercoverState {
    let state = viewingState();
    if (state.round === null) throw new Error('expected round');
    const roundId = state.round.roundId;
    for (let seat = 0; seat <= lastSeat; seat += 1) {
      state = dispatch(
        state,
        { type: 'undercover.role.viewed', roundId },
        seat === 0 ? { kind: 'host' } : { kind: 'seat', seat },
      );
    }
    return state;
  }

  it('waits only after the host views and until everyone has viewed', () => {
    expect(bottomMessage(viewingState(), 'host')).toBeNull();
    expect(bottomMessage(viewingState(), 'seated')).toBeNull();
    expect(bottomMessage(viewedThrough(0), 'host')).toBe('还差 5 人查看');
    expect(bottomMessage(viewedThrough(4), 'seated')).toBe('还差 1 人查看');
    expect(bottomMessage(viewedThrough(5), 'host')).toBe('全员已查看');
    expect(bottomMessage(viewedThrough(5), 'seated')).toBe('等待房主开始');
  });

  it('waits on every seat exactly while the begin key is blocked, naming what it counts', () => {
    const points = [0, 1, 2, 3, 4, 5].map((lastSeat) => {
      const state = viewedThrough(lastSeat);
      const capabilities = createUndercoverRoomCapabilities({
        state,
        isHost: true,
        mySeat: 0,
        requestTakeSeat: vi.fn(),
        requestMoveSeat: vi.fn(),
        leaveSeat: vi.fn(),
        kickSeat: vi.fn(),
        clearSeats: vi.fn(),
        fillBots: vi.fn(),
        configureGame: vi.fn(),
        shareRoom: vi.fn(),
        openProfile: vi.fn(),
        takeOverBots: createBotTakeoverCapability(true, vi.fn()),
      });
      const { actions } = createUndercoverHostManagement({
        state,
        capabilities,
        controls: controlsFor(state, 0),
      });
      const begin = actions.find((action) => action.key === HOST_ACTION_KEYS.startGame);
      if (begin === undefined) throw new Error('Missing begin action');
      const botMark = actions.find((action) => action.key === HOST_ACTION_KEYS.markBotsViewed);
      return { hostLine: bottomMessage(state, 'host'), begin, botMark };
    });
    const viewedNoun = expectHostLineFollowsBeginKey(points, { botMark: 'shown' });
    expect(points.at(-1)?.begin.confirmation?.body).toMatch(
      new RegExp(`^全员已查看${viewedNoun}，`),
    );
  });
});
