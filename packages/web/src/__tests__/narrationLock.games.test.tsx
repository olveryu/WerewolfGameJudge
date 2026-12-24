/**
 * The shared narration lock across every game with narrated night steps, driven through each
 * game's room state hook from a real engine state: while narration plays, the shell model reports
 * narration (the one input from which the room shell hides the action zone, pinned in
 * RoomShell.stage.test.tsx) and every step key the step interaction builds is held with the
 * narration label; once it has played, with no resume due, the same keys are ready again. A room
 * state hook that hands the step interaction anything but the room's narration state fails here.
 */
import {
  avalonEngine,
  type AvalonPublicCommand,
  type AvalonState,
  type AvalonView,
  DEFAULT_AVALON_CONFIG,
  getAvalonNightParticipants,
  projectAvalonStateForUser,
} from '@game-judge/game-engine/games/avalon/public';
import {
  getSecrethitlerNightParticipants,
  projectSecrethitlerStateForUser,
  type SecrethitlerCommand,
  type SecrethitlerState,
  type SecrethitlerView,
} from '@game-judge/game-engine/games/secrethitler/public';
import type {
  GameState,
  RoleId,
  WerewolfPublicCommand,
  WerewolfView,
} from '@game-judge/game-engine/games/werewolf/public';
import { projectWerewolfStateForUser } from '@game-judge/game-engine/games/werewolf/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';

import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import type { RoomPlayerAction } from '@/features/room/model/RoomAction';
import type { RoomRecord } from '@/features/room/model/RoomDirectory';
import { AUDIO_WAITING_LABEL } from '@/features/room/model/RoomPlayerActions';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import { avalonReview } from '@/games/avalon/review/avalonReview';
import { useAvalonRoomState } from '@/games/avalon/room/hooks/useAvalonRoomState';
import { secrethitlerReview } from '@/games/secrethitler/review/secrethitlerReview';
import { useSecrethitlerRoomState } from '@/games/secrethitler/room/hooks/useSecrethitlerRoomState';
import { werewolfReview } from '@/games/werewolf/review/werewolfReview';
import { createBoardNightState } from '@/games/werewolf/room/__tests__/harness/engineNight';
import { useWerewolfRoomState } from '@/games/werewolf/room/hooks/useWerewolfRoomState';
import { createFakeBgm } from '@/test-utils/fakeBgm';
import { roomKeyState } from '@/test-utils/keyGroup';
import { createFakeRoomLink, readyLinkSnapshot, testIdentity } from '@/test-utils/linkSnapshot';
import { successfulRoomCommand } from '@/test-utils/roomCommand';
import {
  buildSecrethitlerTestLobby,
  startSecrethitlerTestGame,
} from '@/test-utils/secrethitlerState';
import { TESTIDS } from '@/testids';

const mockAuth = { currentUserId: 'host' };

vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({
    user: { id: mockAuth.currentUserId, avatarUrl: null, equippedEffect: null },
  }),
}));

vi.mock('@/features/gacha/queries/useGachaQuery', () => ({
  useGachaStatusQuery: () => ({ data: undefined }),
}));

const STEP_KEY_TEST_ID_PREFIX = TESTIDS.stepInteractionButton('');

interface NarratedRoom {
  readonly shellModel: RoomShellModel;
  /** The keys the step interaction built for the acting seat. */
  readonly stepKeys: readonly RoomPlayerAction[];
}

/** Whether the step's narration is still playing or has played. */
type Narration = 'playing' | 'played';

interface NarratedGame {
  readonly gameType: string;
  /** The game's room for a non-host acting seat, while its narration plays or once it has played. */
  readonly render: (narration: Narration) => NarratedRoom;
}

type Roster = GameState['roster'];

/** The signed-in user of a human seat, or null for an empty or bot seat. */
function humanUserOf(roster: Roster, seat: number): string | null {
  const occupant = roster[seat];
  return occupant != null && 'userId' in occupant ? occupant.userId : null;
}

/** The first acting seat held by a human who is not the host, so no host orchestration runs. */
function nonHostActor(roster: Roster, hostUserId: string, actors: readonly number[]) {
  for (const seat of actors) {
    const userId = humanUserOf(roster, seat);
    if (userId !== null && userId !== hostUserId) return { seat, userId };
  }
  throw new Error('[TEST] Expected a non-host human acting seat');
}

const ENTRY_CONTROLLER: RoomEntryController = {
  isReady: true,
  loadingMessage: '',
  showRetryButton: false,
  connection: { status: { kind: 'live' }, pendingDurableCount: 0, onRetryNow: () => {} },
  retry: () => {},
  requestExit: () => {},
};

const SCREEN_CALLBACKS = {
  entryReason: null,
  onOpenMusicSettings: () => {},
  onOpenRoomSettings: () => {},
  onOpenUserSettings: () => {},
} as const;

function roomOf<TGameType extends string>(gameType: TGameType): RoomRecord<TGameType> {
  return testIdentity(gameType).room;
}

function renderInRoomProviders<TResult>(hook: () => TResult): TResult {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(hook, {
    wrapper: ({ children }: { readonly children: ReactNode }) =>
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(MemoryRouter, null, children),
      ),
  }).result.current;
}

function avalonOpeningNight(narration: Narration): AvalonState {
  let commandNumber = 0;
  let state = avalonEngine.createInitialState(
    { ...DEFAULT_AVALON_CONFIG, numberOfPlayers: 5 },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1000, commandId: 'create' },
  );
  const send = (command: AvalonPublicCommand, userId = 'host') => {
    commandNumber += 1;
    const decision = avalonEngine.decide(state, command, {
      actor: { kind: 'user', userId },
      controlledSeat: null,
      nowMs: 1000,
      commandId: `command:${commandNumber}`,
      randomSeed: `seed:${commandNumber}`,
    });
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = decision.events.reduce(avalonEngine.evolve, state);
  };
  const userOf = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);
  for (let seat = 0; seat < 5; seat += 1) {
    send({ type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } }, userOf(seat));
  }
  send({ type: 'avalon.roles.assign', gameSequence: 0 });
  for (let seat = 0; seat < 5; seat += 1) {
    send({ type: 'avalon.role.viewed', gameSequence: state.gameSequence }, userOf(seat));
  }
  send({ type: 'avalon.game.begin', gameSequence: 1 });
  if (narration === 'played') send({ type: 'avalon.audio.ack', audioBatchId: state.audioBatchId });
  return state;
}

function secrethitlerOpeningNight(narration: Narration): SecrethitlerState {
  const states: SecrethitlerState[] = [];
  startSecrethitlerTestGame(buildSecrethitlerTestLobby(), (state) => states.push(state));
  // The first night state is the reveal narration; the next is the same step once it has played.
  const opening = states.findIndex((state) => state.phase.kind === 'night');
  const state = states[narration === 'playing' ? opening : opening + 1];
  if (opening === -1 || state?.phase.kind !== 'night') {
    throw new Error(`[TEST] Expected the opening night with its narration ${narration}`);
  }
  return state;
}

const WEREWOLF_ROLES: readonly RoleId[] = [
  'villager',
  'villager',
  'villager',
  'villager',
  'wolf',
  'wolf',
  'wolf',
  'wolf',
  'seer',
  'witch',
  'hunter',
  'idiot',
];
const WEREWOLF_SEER_SEAT = 8;

function werewolfSeerTurn(narration: Narration): GameState {
  const state = createBoardNightState(
    '预女猎白',
    (candidate) => candidate.nightState?.slice.current?.stepId === 'seerCheck',
    { wolfKill: { actionKey: 'wolfKillAbstain' } },
    new Map(WEREWOLF_ROLES.map((role, seat) => [seat, role])),
  );
  if (state.isAudioPlaying) throw new Error('[TEST] Expected the seer turn after its narration');
  return narration === 'playing'
    ? { ...state, isAudioPlaying: true, pendingAudioEffects: [{ audioKey: 'seer' }] }
    : state;
}

const GAMES: readonly NarratedGame[] = [
  {
    gameType: 'werewolf',
    render: (narration) => {
      const state = werewolfSeerTurn(narration);
      const { userId } = nonHostActor(state.roster, state.hostUserId, [WEREWOLF_SEER_SEAT]);
      mockAuth.currentUserId = userId;
      const view = projectWerewolfStateForUser(state, userId);
      const session = createFakeRoomLink<WerewolfView, WerewolfPublicCommand>(
        readyLinkSnapshot(
          testIdentity('werewolf', { userId, hostUserId: state.hostUserId }),
          createRoomSnapshot(view, 1),
        ),
        async () => successfulRoomCommand(view),
      );
      const room = renderInRoomProviders(() =>
        useWerewolfRoomState(
          {
            ...SCREEN_CALLBACKS,
            room: roomOf('werewolf'),
            session,
            review: werewolfReview,
            entryController: ENTRY_CONTROLLER,
            audio: {
              playEffect: vi.fn(async () => undefined),
              preload: vi.fn(),
              stopNarration: vi.fn(),
              ...createFakeBgm(),
              setBgmVolume: vi.fn(),
              setGameAudioVolume: vi.fn(),
            },
          },
          false,
        ),
      );
      // The werewolf action list drops step keys while narration plays, so read them at the source.
      return { shellModel: room.shellModel, stepKeys: room.night.actions };
    },
  },
  {
    gameType: 'avalon',
    render: (narration) => {
      const state = avalonOpeningNight(narration);
      const { userId } = nonHostActor(
        state.roster,
        state.hostUserId,
        getAvalonNightParticipants(state.roles, 'evilReveal'),
      );
      mockAuth.currentUserId = userId;
      const view = projectAvalonStateForUser(state, userId);
      const session = createFakeRoomLink<AvalonView, AvalonPublicCommand>(
        readyLinkSnapshot(testIdentity('avalon', { userId }), createRoomSnapshot(view, 1)),
        async () => successfulRoomCommand(view),
      );
      const shellModel = renderInRoomProviders(() =>
        useAvalonRoomState({
          ...SCREEN_CALLBACKS,
          room: roomOf('avalon'),
          session,
          review: avalonReview,
          entryController: ENTRY_CONTROLLER,
          audio: {
            preload: vi.fn(),
            playEffect: vi.fn(async () => undefined),
            stopNarration: vi.fn(),
            ...createFakeBgm(),
            setBgmVolume: vi.fn(),
            setGameAudioVolume: vi.fn(),
          },
        }),
      ).shellModel;
      return { shellModel, stepKeys: stepKeysInZone(shellModel) };
    },
  },
  {
    gameType: 'secrethitler',
    render: (narration) => {
      const state = secrethitlerOpeningNight(narration);
      const { userId } = nonHostActor(
        state.roster,
        state.hostUserId,
        getSecrethitlerNightParticipants(state),
      );
      mockAuth.currentUserId = userId;
      const view = projectSecrethitlerStateForUser(state, userId);
      const session = createFakeRoomLink<SecrethitlerView, SecrethitlerCommand>(
        readyLinkSnapshot(testIdentity('secrethitler', { userId }), createRoomSnapshot(view, 1)),
        async () => successfulRoomCommand(view),
      );
      const shellModel = renderInRoomProviders(() =>
        useSecrethitlerRoomState({
          ...SCREEN_CALLBACKS,
          room: roomOf('secrethitler'),
          session,
          review: secrethitlerReview,
          entryController: ENTRY_CONTROLLER,
          audio: {
            playEffect: vi.fn(async () => undefined),
            preload: vi.fn(),
            stopNarration: vi.fn(),
            ...createFakeBgm(),
            setBgmVolume: vi.fn(),
            setGameAudioVolume: vi.fn(),
          },
        }),
      ).shellModel;
      return { shellModel, stepKeys: stepKeysInZone(shellModel) };
    },
  },
];

function stepKeysInZone(model: RoomShellModel): readonly RoomPlayerAction[] {
  return model.playerActions.actions.filter(
    (action) => action.testID?.startsWith(STEP_KEY_TEST_ID_PREFIX) === true,
  );
}

describe('shared narration lock', () => {
  it.each(GAMES)(
    '$gameType room state holds every step key while narration plays',
    ({ render }) => {
      const { shellModel, stepKeys: keys } = render('playing');
      expect(shellModel.isAudioPlaying).toBe(true);
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys) {
        expect(roomKeyState(key)).toEqual({ kind: 'blocked', reason: AUDIO_WAITING_LABEL });
      }
    },
  );

  it.each(GAMES)(
    '$gameType room state readies the same step keys once narration has played',
    ({ render }) => {
      const playing = render('playing').stepKeys.map((key) => key.testID);
      const { shellModel, stepKeys: keys } = render('played');
      expect(shellModel.isAudioPlaying).toBe(false);
      expect(keys.length).toBeGreaterThan(0);
      expect(keys.map((key) => key.testID)).toEqual(playing);
      for (const key of keys) expect(roomKeyState(key)?.kind).toBe('ready');
    },
  );
});
