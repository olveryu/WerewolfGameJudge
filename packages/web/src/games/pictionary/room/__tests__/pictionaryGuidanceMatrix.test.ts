/**
 * Pictionary guidance matrix: every (phase × viewer) cell declared in
 * pictionaryGuidanceMatrix.ts is held true against
 * createPictionaryRoomShellModel, with states produced by the real
 * engine. Relay steps are crossed by expiring timed phases at their
 * deadlines and resolving every settling task with an empty entry,
 * never by hand-assembling states.
 */
import {
  createPictionaryCommand,
  decidePictionaryCommand,
  DEFAULT_PICTIONARY_CONFIG,
  getPictionaryOccupiedSeatCount,
  getPictionaryRelayStepCount,
  getPictionaryUserSeat,
  isPictionaryRoomFull,
  type PictionaryCommandInput,
  pictionaryEngine,
  type PictionaryPhase,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';

import {
  createBotTakeoverCapability,
  createRoomSetupCapabilities,
  createViewProfilesCapability,
  type RoomCapabilities,
} from '@/features/room/model/RoomCapabilities';
import type { RoomViewerAudience } from '@/features/room/model/RoomViewer';
import type { RoomReviewEntry } from '@/features/room/review/roomReviewActions';
import { expectZoneHierarchy } from '@/test-utils/expectZoneHierarchy';
import { testKeyGroup } from '@/test-utils/keyGroup';
import { viewerFor } from '@/test-utils/roomViewer';

import { pictionaryReview } from '../../review/pictionaryReview';
import { PICTIONARY_GUIDANCE_MATRIX } from '../pictionaryGuidanceMatrix';
import {
  createPictionaryRoomShellModel,
  createPictionarySeatDataSource,
} from '../pictionaryRoomAdapter';

/** Mirrors the hook's capability assembly: shared setup capabilities + host-only takeover. */
function testCapabilities(input: {
  readonly state: PictionaryState;
  readonly isHost: boolean;
  readonly mySeat: number | null;
  readonly shareRoom: () => void;
}): RoomCapabilities {
  const isLobby = input.state.phase === 'lobby';
  return {
    ...createRoomSetupCapabilities({
      isSetup: isLobby,
      isHost: input.isHost,
      supportsBots: true,
      mySeat: input.mySeat,
      hasOccupiedSeats: getPictionaryOccupiedSeatCount(input.state) > 0,
      isRoomFull: isPictionaryRoomFull(input.state),
      requestTakeSeat: vi.fn(),
      requestMoveSeat: vi.fn(),
      leaveSeat: vi.fn(),
      kickSeat: vi.fn(),
      clearSeats: vi.fn(),
      fillBots: vi.fn(),
      configureGame: vi.fn(),
      shareRoom: input.shareRoom,
    }),
    canViewProfiles: createViewProfilesCapability(isLobby, vi.fn()),
    canTakeOverBots: createBotTakeoverCapability(input.isHost, vi.fn()),
  };
}

const PHASES: readonly PictionaryPhase[] = [
  'lobby',
  'answering',
  'settling',
  'transition',
  'gallery',
  'ended',
];

interface Session {
  readonly state: PictionaryState;
  dispatch(command: PictionaryCommandInput, userId?: string): void;
  /** Advances the armed phase the way the server does: system settle at the deadline. */
  settle(): void;
}

function createSession(): Session {
  let now = 1000;
  let state = pictionaryEngine.createInitialState(
    { ...DEFAULT_PICTIONARY_CONFIG, numberOfPlayers: 4 },
    { roomCode: '2468', hostUserId: 'host', nowMs: now, commandId: 'create' },
  );
  const dispatch = (command: PictionaryCommandInput, userId = 'host') => {
    const seat = getPictionaryUserSeat(state, userId) ?? 0;
    const decision = decidePictionaryCommand(state, createPictionaryCommand(state, command, seat), {
      actor: { kind: 'user', userId },
      controlledSeat: null,
      nowMs: now,
      commandId: `command-${now}`,
      randomSeed: 'matrix',
    });
    if (decision.kind !== 'commit') throw new Error(decision.reason);
    for (const event of decision.events) state = pictionaryEngine.evolve(state, event);
    state = pictionaryEngine.normalize(state);
  };
  return {
    get state() {
      return state;
    },
    dispatch,
    settle() {
      if (state.deadlineAt === null) throw new Error(`phase ${state.phase} has no deadline`);
      now = state.deadlineAt;
      const decision = decidePictionaryCommand(
        state,
        { type: 'pictionary.phase.settleExpired' },
        {
          actor: { kind: 'system', effectId: 'effect:1' },
          controlledSeat: null,
          nowMs: now,
          commandId: `command-${now}`,
          randomSeed: 'matrix',
        },
      );
      if (decision.kind !== 'commit') throw new Error(decision.reason);
      for (const event of decision.events) state = pictionaryEngine.evolve(state, event);
      state = pictionaryEngine.normalize(state);
    },
  };
}

const seatUser = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);

function startedSession(): Session {
  const session = createSession();
  for (let seat = 0; seat < 4; seat += 1) {
    session.dispatch(
      { type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } },
      seatUser(seat),
    );
  }
  session.dispatch({ type: 'pictionary.game.begin' });
  if (session.state.phase !== 'answering') throw new Error('expected answering');
  return session;
}

/** Resolves every seat's task of the settling step with an empty entry. */
function settleStep(session: Session) {
  for (let seat = 0; seat < 4; seat += 1) {
    session.dispatch({ type: 'pictionary.task.empty.submit' }, seatUser(seat));
  }
  if (session.state.phase !== 'transition') throw new Error('expected transition');
}

/**
 * Every seat marks its untimed task done, arming the 5 s countdown; its expiry opens the
 * collection (settling).
 */
function finishAnswering(session: Session) {
  for (let seat = 0; seat < 4; seat += 1) {
    session.dispatch({ type: 'pictionary.task.ready.set', isReady: true }, seatUser(seat));
  }
  if (session.state.phase !== 'answering') throw new Error('expected the armed answering');
  session.settle();
  if (phaseOf(session) !== 'settling') throw new Error('expected settling');
}

/** Crosses one relay step: finish answering, settle all tasks, expire transition. */
function crossStep(session: Session) {
  finishAnswering(session);
  settleStep(session);
  session.settle();
}

function stateFor(phase: PictionaryPhase): PictionaryState {
  if (phase === 'lobby') return createSession().state;
  const session = startedSession();
  switch (phase) {
    case 'answering':
      return session.state;
    case 'settling':
      finishAnswering(session);
      return session.state;
    case 'transition':
      finishAnswering(session);
      settleStep(session);
      return session.state;
    case 'gallery': {
      const steps = getPictionaryRelayStepCount(4);
      for (let step = 0; step < steps; step += 1) crossStep(session);
      if (session.state.phase !== 'gallery') throw new Error('expected gallery');
      return session.state;
    }
    case 'ended': {
      const steps = getPictionaryRelayStepCount(4);
      for (let step = 0; step < steps; step += 1) crossStep(session);
      if (session.state.phase !== 'gallery') throw new Error('expected gallery');
      session.dispatch({ type: 'pictionary.gallery.finish' });
      if (phaseOf(session) !== 'ended') throw new Error('expected ended');
      return session.state;
    }
    default:
      throw new Error(`unhandled phase ${phase}`);
  }
}

/** Reads the phase through a call so TS narrowing never goes stale across dispatches. */
const phaseOf = (session: Session): PictionaryPhase => session.state.phase;

function bottomMessage(state: PictionaryState, audience: RoomViewerAudience): string | null {
  const viewer = viewerFor(audience);
  const capabilities = testCapabilities({
    state,
    isHost: viewer.isHost,
    mySeat: viewer.seat,
    shareRoom: vi.fn(),
  });
  // The entry the room hook hands the adapter: present once the review exists.
  const review: RoomReviewEntry | null =
    pictionaryReview.resolve({ state, viewer, roomCode: '2468' }).kind === 'notEnded'
      ? null
      : { isEnabled: true, onPress: vi.fn() };
  const model = createPictionaryRoomShellModel({
    commands: testKeyGroup(),
    roomCode: '2468',
    viewer,
    capabilities,
    onBack: vi.fn<() => void>(),
    onTitlePress: vi.fn(),
    onTitleLongPress: vi.fn(),
    user: { id: viewer.userId, avatarUrl: null },
    gachaStatus: null,
    onUserActionPress: vi.fn(),
    connection: {
      status: { kind: 'live' },
      pendingDurableCount: 0,
      onRetryNow: vi.fn(),
    },
    state,
    seatSource: createPictionarySeatDataSource({
      state,
      revision: 1,
      myUserId: viewer.userId,
      controlledSeat: null,
    }),
    seatsVisuallyDisabled: false,
    onSeatPress: vi.fn(),
    onBotSeatLongPress: null,
    seatConfirmation: null,
    profile: null,
    share: {
      isVisible: false,
      roomCode: '2468',
      roomUrl: 'https://example.test/2468',
      open: vi.fn(),
      close: vi.fn(),
      copyLink: vi.fn(async () => undefined),
      shareImage: vi.fn(async () => undefined),
    },
    review,
    buildHostManagement: () => null,
    controlledSeat: null,
  });
  expectZoneHierarchy(model, `${model.phase} x ${audience}`);
  return model.playerActions.message;
}

describe('PICTIONARY_GUIDANCE_MATRIX', () => {
  it('covers exactly the PictionaryPhase union, each exempt cell with a reason', () => {
    expect(Object.keys(PICTIONARY_GUIDANCE_MATRIX).sort()).toEqual([...PHASES].sort());
    for (const row of Object.values(PICTIONARY_GUIDANCE_MATRIX)) {
      for (const cell of Object.values(row)) {
        if (cell.kind === 'exempt') expect(cell.reason.length).toBeGreaterThan(0);
      }
    }
  });

  it.each(PHASES)('holds every viewer cell in phase %s', (phase) => {
    const state = stateFor(phase);
    for (const viewer of ['host', 'seated', 'spectator'] as const) {
      const cell = PICTIONARY_GUIDANCE_MATRIX[phase][viewer];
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
