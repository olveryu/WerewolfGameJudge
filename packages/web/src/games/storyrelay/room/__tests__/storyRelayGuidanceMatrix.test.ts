/**
 * StoryRelay guidance matrix: every (phase × viewer) cell declared in
 * storyRelayGuidanceMatrix.ts is held true against
 * createStoryRelayRoomShellModel, with states produced by the real
 * engine (all seats mark each writing step ready, every seat resolves its
 * settling task with an empty entry, timed phases expire at their
 * deadlines).
 */
import {
  DEFAULT_STORY_RELAY_CONFIG,
  getStoryRelayTaskForSeat,
  type StoryRelayCommand,
  storyRelayEngine,
  type StoryRelayState,
} from '@game-judge/game-engine/games/storyrelay/public';

import type { RoomSeatController } from '@/features/room/controllers/useRoomSeatController';
import type { RoomCapabilities } from '@/features/room/model/RoomCapabilities';
import {
  createBotTakeoverCapability,
  createRoomSetupCapabilities,
} from '@/features/room/model/RoomCapabilities';
import type { RoomViewerAudience } from '@/features/room/model/RoomViewer';
import type { RoomReviewEntry } from '@/features/room/review/roomReviewActions';
import { expectZoneHierarchy } from '@/test-utils/expectZoneHierarchy';
import { testKeyGroup } from '@/test-utils/keyGroup';
import { viewerFor } from '@/test-utils/roomViewer';

import { storyRelayReview } from '../../review/storyRelayReview';
import { STORY_RELAY_GUIDANCE_MATRIX } from '../storyRelayGuidanceMatrix';
import { createStoryRelayRoomShellModel } from '../storyRelayRoomAdapter';

type Phase = StoryRelayState['phase'];
const PHASES: readonly Phase[] = [
  'lobby',
  'dealing',
  'answering',
  'settling',
  'transition',
  'gallery',
  'ended',
];

type CommandContext = Parameters<typeof storyRelayEngine.decide>[2];

interface Session {
  readonly state: StoryRelayState;
  send(command: StoryRelayCommand, userId?: string, controlledSeat?: number | null): void;
  /** Advances the armed phase the way the server does: system settle at the deadline. */
  settle(): void;
}

function createSession(wordSource: 'free' | 'normal' = 'free'): Session {
  let commandNumber = 0;
  let now = 1000;
  let state: StoryRelayState = storyRelayEngine.createInitialState(
    { ...DEFAULT_STORY_RELAY_CONFIG, wordSource, numberOfPlayers: 4 },
    { roomCode: '1234', hostUserId: 'host', nowMs: now, commandId: 'create' },
  );
  const send = (
    command: StoryRelayCommand,
    userId = 'host',
    controlledSeat: number | null = null,
  ) => {
    const context: CommandContext = {
      actor: { kind: 'user', userId },
      controlledSeat,
      nowMs: now,
      commandId: `command:${commandNumber++}`,
      randomSeed: `seed:${commandNumber}`,
    };
    const decision = storyRelayEngine.decide(state, command, context);
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = decision.events.reduce(storyRelayEngine.evolve, state);
  };
  const sendSystem = (command: StoryRelayCommand) => {
    const context: CommandContext = {
      actor: { kind: 'system', effectId: 'effect:1' },
      controlledSeat: null,
      nowMs: now,
      commandId: `command:${commandNumber++}`,
      randomSeed: `seed:${commandNumber}`,
    };
    const decision = storyRelayEngine.decide(state, command, context);
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = decision.events.reduce(storyRelayEngine.evolve, state);
  };
  return {
    get state() {
      return state;
    },
    send,
    settle() {
      if (state.deadlineAt === null) throw new Error(`phase ${state.phase} has no deadline`);
      now = state.deadlineAt;
      sendSystem({ type: 'storyrelay.phase.settleExpired' });
    },
  };
}

function startedSession(wordSource: 'free' | 'normal' = 'free'): Session {
  const session = createSession(wordSource);
  session.send({ type: 'room.seat.take', seat: 0, profile: { displayName: '房主' } });
  // Bot seats: the host resolves their settling tasks through the
  // takeover seat (controlledSeat is only legal for bot seats), the
  // same driving path as the engine relay-chain contract test.
  session.send({ type: 'room.seat.fillBots' });
  session.send({ type: 'storyrelay.game.begin' });
  if (session.state.phase !== (wordSource === 'free' ? 'answering' : 'dealing'))
    throw new Error('Unexpected start phase');
  return session;
}

/** Resolves every seat's settling task with an empty entry, landing in transition. */
function settleStep(session: Session) {
  for (let seat = 0; seat < 4; seat += 1) {
    const task = getStoryRelayTaskForSeat(session.state, seat);
    if (task === null) throw new Error(`no task for seat ${seat}`);
    session.send(
      {
        type: 'storyrelay.task.empty.submit',
        roundId: task.roundId,
        stepIndex: task.stepIndex,
        chainId: task.chainId,
      },
      'host',
      seat === 0 ? null : seat,
    );
  }
  if (session.state.phase !== 'transition') throw new Error('expected transition');
}

function finishWriting(session: Session) {
  for (let seat = 0; seat < session.state.config.numberOfPlayers; seat += 1) {
    const task = getStoryRelayTaskForSeat(session.state, seat);
    if (task === null) throw new Error(`no task for seat ${seat}`);
    session.send(
      {
        type: 'storyrelay.task.ready.set',
        roundId: task.roundId,
        stepIndex: task.stepIndex,
        chainId: task.chainId,
        isReady: true,
      },
      'host',
      seat === 0 ? null : seat,
    );
  }
  if (session.state.phase !== 'settling') throw new Error('expected settling');
}

function crossStep(session: Session) {
  finishWriting(session);
  settleStep(session);
  session.settle();
}

function stateFor(phase: Phase): StoryRelayState {
  if (phase === 'lobby') return createSession().state;
  if (phase === 'dealing') return startedSession('normal').state;
  const session = startedSession();
  switch (phase) {
    case 'answering':
      return session.state;
    case 'settling':
      finishWriting(session);
      return session.state;
    case 'transition':
      finishWriting(session);
      settleStep(session);
      return session.state;
    case 'gallery':
      for (let step = 0; step < 4; step += 1) crossStep(session);
      if (session.state.phase !== 'gallery') throw new Error('expected gallery');
      return session.state;
    case 'ended':
      for (let step = 0; step < 4; step += 1) crossStep(session);
      if (session.state.phase !== 'gallery') throw new Error('expected gallery');
      session.send({
        type: 'storyrelay.gallery.finish',
        phaseRevision: session.state.phaseRevision,
      });
      if (phaseOf(session) !== 'ended') throw new Error('expected ended');
      return session.state;
    default:
      throw new Error(`unhandled phase ${phase}`);
  }
}

/** Reads the phase through a call so TS narrowing never goes stale across sends. */
const phaseOf = (session: Session): Phase => session.state.phase;

function capabilities(): RoomCapabilities {
  return {
    ...createRoomSetupCapabilities({
      isSetup: true,
      isHost: true,
      mySeat: 0,
      supportsBots: true,
      hasOccupiedSeats: true,
      isRoomFull: true,
      requestTakeSeat: vi.fn(),
      requestMoveSeat: vi.fn(),
      leaveSeat: vi.fn(),
      kickSeat: vi.fn(),
      clearSeats: vi.fn(),
      fillBots: vi.fn(),
      configureGame: vi.fn(),
      shareRoom: vi.fn(),
    }),
    canViewProfiles: { isAllowed: true, execute: vi.fn() },
    canTakeOverBots: createBotTakeoverCapability(true, vi.fn()),
  };
}

const seatController: RoomSeatController = {
  pendingAction: null,
  isSubmitting: false,
  requestTakeSeat: vi.fn(),
  requestMoveSeat: vi.fn(),
  confirm: vi.fn(async () => undefined),
  cancel: vi.fn(),
};

function bottomMessage(state: StoryRelayState, audience: RoomViewerAudience): string | null {
  const viewer = viewerFor(audience);
  // The entry the room hook hands the adapter: present once the review exists.
  const review: RoomReviewEntry | null =
    storyRelayReview.resolve({ state, viewer, roomCode: '1234' }).kind === 'notEnded'
      ? null
      : { isEnabled: true, onPress: vi.fn() };
  const model = createStoryRelayRoomShellModel({
    commands: testKeyGroup(),
    roomCode: '1234',
    viewer,
    capabilities: capabilities(),
    onBack: vi.fn<() => void>(),
    onTitlePress: vi.fn(),
    user: { id: viewer.userId, avatarUrl: null },
    gachaStatus: undefined,
    onUserActionPress: vi.fn(),
    connection: {
      status: { kind: 'live' },
      pendingDurableCount: 0,
      onRetryNow: vi.fn(),
    },
    state,
    revision: 2,
    controlledSeat: null,
    seatsVisuallyDisabled: false,
    onSeatPress: vi.fn(),
    onBotSeatLongPress: null,
    seatController,
    profileSelection: null,
    onProfileClose: vi.fn(),
    onProfileLeaveSeat: vi.fn(),
    share: {
      isVisible: false,
      roomCode: '1234',
      roomUrl: 'https://example.test/1234',
      open: vi.fn(),
      close: vi.fn(),
      copyLink: vi.fn(async () => undefined),
      shareImage: vi.fn(async () => undefined),
    },
    isLobby: state.phase === 'lobby',
    review,
    buildHostManagement: () => ({ task: null, actions: [] }),
    releaseBot: vi.fn(),
  });
  expectZoneHierarchy(model, `${model.phase} x ${audience}`);
  return model.playerActions.message;
}

describe('STORY_RELAY_GUIDANCE_MATRIX', () => {
  it('covers exactly the phase union, each exempt cell with a reason', () => {
    expect(Object.keys(STORY_RELAY_GUIDANCE_MATRIX).sort()).toEqual([...PHASES].sort());
    for (const row of Object.values(STORY_RELAY_GUIDANCE_MATRIX)) {
      for (const cell of Object.values(row)) {
        if (cell.kind === 'exempt') expect(cell.reason.length).toBeGreaterThan(0);
      }
    }
  });

  it.each(PHASES)('holds every viewer cell in phase %s', (phase) => {
    const state = stateFor(phase);
    for (const viewer of ['host', 'seated', 'spectator'] as const) {
      const cell = STORY_RELAY_GUIDANCE_MATRIX[phase][viewer];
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
