/**
 * The shared narration lock across every game with narrated night steps: while narration plays,
 * each game's night interaction holds every step key with the narration label and presents no
 * zone interaction, and the room shell hides the action zone from the shell model alone.
 */
import {
  avalonEngine,
  type AvalonPublicCommand,
  type AvalonState,
  DEFAULT_AVALON_CONFIG,
  getAvalonNightParticipants,
  getAvalonViewModel,
} from '@game-judge/game-engine/games/avalon/public';
import {
  getSecrethitlerNightParticipants,
  getSecrethitlerViewModel,
  type SecrethitlerState,
} from '@game-judge/game-engine/games/secrethitler/public';
import {
  type GameState,
  getWerewolfViewModel,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';
import { renderHook } from '@testing-library/react';

import { isNarrationSuspended } from '@/features/room/model/audioPlaybackLock';
import { AUDIO_WAITING_LABEL } from '@/features/room/model/RoomPlayerActions';
import type { StepInteraction } from '@/features/room/steps/useStepInteraction';
import { useAvalonNightInteraction } from '@/games/avalon/room/hooks/useAvalonNightInteraction';
import { useSecrethitlerNightInteraction } from '@/games/secrethitler/room/hooks/useSecrethitlerNightInteraction';
import { createBoardNightState } from '@/games/werewolf/room/__tests__/harness/engineNight';
import { useWerewolfNightInteraction } from '@/games/werewolf/room/hooks/useWerewolfNightInteraction';
import { roomKeyState, testKeyGroup } from '@/test-utils/keyGroup';
import {
  buildSecrethitlerTestLobby,
  startSecrethitlerTestGame,
} from '@/test-utils/secrethitlerState';

interface NarratedGame {
  readonly gameType: string;
  /** Renders the game's night interaction for an acting seat while its narration plays. */
  readonly renderPlaying: () => StepInteraction;
}

const PLAYING = { isAudioPlaying: true, isResumeDue: false } as const;

function avalonOpeningNight(): AvalonState {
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
  send({ type: 'avalon.roles.assign' });
  for (let seat = 0; seat < 5; seat += 1) {
    send({ type: 'avalon.role.viewed', gameSequence: state.gameSequence }, userOf(seat));
  }
  send({ type: 'avalon.game.begin' });
  return state;
}

function secrethitlerOpeningNight(): SecrethitlerState {
  const states: SecrethitlerState[] = [];
  startSecrethitlerTestGame(buildSecrethitlerTestLobby(), (state) => states.push(state));
  const opening = states.find((state) => state.phase.kind === 'night' && state.isAudioPlaying);
  if (opening === undefined) throw new Error('Expected the opening night narration');
  return opening;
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

function werewolfSeerTurnDuringNarration(): GameState {
  const state = createBoardNightState(
    '预女猎白',
    (candidate) => candidate.nightState?.slice.current?.stepId === 'seerCheck',
    { wolfKill: { actionKey: 'wolfKillAbstain' } },
    new Map(WEREWOLF_ROLES.map((role, seat) => [seat, role])),
  );
  return { ...state, isAudioPlaying: true, pendingAudioEffects: [{ audioKey: 'seer' }] };
}

const GAMES: readonly NarratedGame[] = [
  {
    gameType: 'werewolf',
    renderPlaying: () => {
      const state = werewolfSeerTurnDuringNarration();
      return renderHook(() =>
        useWerewolfNightInteraction({
          state,
          viewModel: getWerewolfViewModel(state, { seat: WEREWOLF_SEER_SEAT, isHost: false }),
          userId: 'seer',
          roomId: 'room',
          effectiveSeat: WEREWOLF_SEER_SEAT,
          controlledSeat: null,
          submit: vi.fn().mockResolvedValue(true),
          narration: PLAYING,
          isReadingRoomInformation: false,
          commands: testKeyGroup(),
          hasPendingDurable: false,
          nowMs: 1000,
        }),
      ).result.current.interaction;
    },
  },
  {
    gameType: 'avalon',
    renderPlaying: () => {
      const state = avalonOpeningNight();
      const seat = getAvalonNightParticipants(state.roles, 'evilReveal')[0];
      if (seat === undefined) throw new Error('Expected an evilReveal participant');
      return renderHook(() =>
        useAvalonNightInteraction({
          state,
          viewModel: getAvalonViewModel(state, seat),
          userId: seat === 0 ? 'host' : `u${seat}`,
          roomId: 'room',
          effectiveSeat: seat,
          controlledSeat: null,
          submit: vi.fn().mockResolvedValue(true),
          narration: PLAYING,
          commands: testKeyGroup(),
          hasPendingDurable: false,
        }),
      ).result.current;
    },
  },
  {
    gameType: 'secrethitler',
    renderPlaying: () => {
      const state = secrethitlerOpeningNight();
      const seat = getSecrethitlerNightParticipants(state)[0];
      if (seat === undefined) throw new Error('Expected a first-night participant');
      return renderHook(() =>
        useSecrethitlerNightInteraction({
          state,
          viewModel: getSecrethitlerViewModel(state, seat),
          userId: seat === 1 ? 'u1' : 'host',
          roomId: 'room',
          effectiveSeat: seat,
          controlledSeat: null,
          submit: vi.fn().mockResolvedValue(true),
          narration: PLAYING,
          commands: testKeyGroup(),
          hasPendingDurable: false,
        }),
      ).result.current;
    },
  },
];

describe('shared narration lock', () => {
  it('suspends steps for narration and for the unanswered resume gate', () => {
    expect(isNarrationSuspended(PLAYING)).toBe(true);
    expect(isNarrationSuspended({ isAudioPlaying: false, isResumeDue: true })).toBe(true);
    expect(isNarrationSuspended({ isAudioPlaying: false, isResumeDue: false })).toBe(false);
  });

  it.each(GAMES)('$gameType holds every step key while narration plays', ({ renderPlaying }) => {
    const probe = renderPlaying();
    expect(probe.actions.length).toBeGreaterThan(0);
    for (const action of probe.actions) {
      expect(roomKeyState(action)).toEqual({ kind: 'blocked', reason: AUDIO_WAITING_LABEL });
    }
    expect(probe.interaction).toBeNull();
  });
});
