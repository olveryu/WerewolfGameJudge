/**
 * Fixed room states for the visual gate (UI drift lock P2).
 *
 * Dealing, word choice and night order are random in a real room, so a room screen is not
 * reproducible from the UI flow. Each fixture here plays a game through the real engine with
 * fixed seeds (the same builders the client unit tests use), and `serveRoomFixture` hands that
 * state to the page in place of the server's snapshot, over the room's own socket protocol
 * (Playwright `routeWebSocket`, the network-mocking route Playwright documents for this). The
 * room itself is created through the real flow, so the directory record, the signed-in user and
 * every other request stay real; only the room socket is answered from the fixture.
 */
import type { Page, WebSocketRoute } from '@playwright/test';
import { z } from 'zod';

import type { AvalonState } from '../../packages/game-engine/src/games/avalon/public';
import {
  type DecryptoState,
  type DecryptoTeam,
  projectDecryptoStateForUser,
} from '../../packages/game-engine/src/games/decrypto/public';
import {
  DRAWBLUFF_REASONS,
  type DrawbluffState,
  projectDrawbluffStateForUser,
} from '../../packages/game-engine/src/games/drawbluff/public';
import {
  DEFAULT_DRAWGUESS_CONFIG,
  type DrawGuessCommand,
  drawGuessEngine,
  type DrawGuessReaction,
} from '../../packages/game-engine/src/games/drawguess/public';
import type { SecrethitlerState } from '../../packages/game-engine/src/games/secrethitler/public';
import { projectSpotmatchStateForUser } from '../../packages/game-engine/src/games/spotmatch/public';
import {
  projectToolboxStateForUser,
  type ToolboxConfig,
  toolboxEngine,
} from '../../packages/game-engine/src/games/toolbox/public';
import type {
  UndercoverRole,
  UndercoverWordPair,
} from '../../packages/game-engine/src/games/undercover/public';
import {
  type GameState,
  GameStatus,
  getWerewolfViewModel,
  PRESET_TEMPLATES,
  type RoleId,
  werewolfEngine,
} from '../../packages/game-engine/src/games/werewolf/public';
import { createEngineDriver } from '../../packages/game-engine/src/platform/engine/__tests__/engineDriver';
import type { BaseGameState } from '../../packages/game-engine/src/platform/protocol/roomSnapshot';
import {
  createRoomSnapshot,
  type RoomSnapshot,
} from '../../packages/game-engine/src/platform/protocol/roomSnapshot';
import { createSeededRng } from '../../packages/game-engine/src/platform/random';
import {
  createCommandDecidedFrame,
  createCommandUnavailableFrame,
  createSyncFrame,
  createSyncSnapshotFrame,
  parseClientFrame,
} from '../../packages/game-engine/src/platform/realtime/protocol';
import {
  botSeatOccupant,
  type RosterMap,
} from '../../packages/game-engine/src/platform/room/seating/roster';
import type { SeatOccupant } from '../../packages/game-engine/src/platform/room/seating/types';
import {
  createAssignedEngineGame,
  createEngineGame,
  type EngineGame,
} from '../../packages/web/src/games/werewolf/room/__tests__/harness/engineGame';
import {
  createBoardNightState,
  playBoardNight,
  playBoardNightGame,
} from '../../packages/web/src/games/werewolf/room/__tests__/harness/engineNight';
import { playAvalonTestGame } from '../../packages/web/src/test-utils/avalonState';
import {
  buildDecryptoRoundCompleteTestGame,
  buildDecryptoRoundsTestGame,
  buildDecryptoTestLobby,
  buildDecryptoTiebreakTestGame,
  decryptoTestSeat,
  driveDecryptoTestCommand,
  playingRound,
  settleDecryptoTestTiebreak,
  submitDecryptoTestAsSeat,
  submitDecryptoTestClues,
} from '../../packages/web/src/test-utils/decryptoState';
import {
  buildDrawbluffTestLobby,
  driveDrawbluffSystemCommand,
  driveDrawbluffTestCommand,
  playDrawbluffTestGameToStage,
  startDrawbluffTestGame,
} from '../../packages/web/src/test-utils/drawbluffState';
import { playDrawGuessTestGame } from '../../packages/web/src/test-utils/drawguessState';
import { playFibkingTestRound } from '../../packages/web/src/test-utils/fibkingState';
import {
  drivePictionaryTestCommand,
  playPictionaryTestRound,
} from '../../packages/web/src/test-utils/pictionaryState';
import {
  buildSecrethitlerPhaseStates,
  playSecrethitlerToPolicyPeek,
} from '../../packages/web/src/test-utils/secrethitlerState';
import {
  buildSpotmatchTestLobby,
  endSpotmatchTestGame,
  startSpotmatchTestGame,
} from '../../packages/web/src/test-utils/spotmatchState';
import {
  driveStoryRelayTestSeatCommand,
  playStoryRelayTestRound,
  storyRelayTestText,
} from '../../packages/web/src/test-utils/storyrelayState';
import { playUndercoverTestRound } from '../../packages/web/src/test-utils/undercoverState';
import { DECRYPTO_PAST_CLUE_DATA, type DecryptoPastClueGroup } from './decryptoPastClueData';

/** The room identity a fixture was built for, rebound to the real room on the page. */
interface FixtureIdentity {
  readonly roomCode: string;
  readonly hostUserId: string;
  /**
   * The seated non-host the page plays, for a fixture viewed by a player who is not the host:
   * serveRoomFixture maps it to the one seated non-host of the real room (the page's user, who
   * joined another context's room and took a seat). Absent: the page's user is the host.
   */
  readonly viewerUserId?: string;
}

export interface RoomFixture {
  readonly state: BaseGameState<string>;
  /** The room code and host user id the builder used (see each builder's source). */
  readonly identity: FixtureIdentity;
  /**
   * For a phase with a running countdown, the page clock at the capture (25 seconds before its
   * deadline, so the countdown shows a mid-count value); null for a phase without one, whose
   * screen does not read the clock.
   */
  readonly countdownCaptureAtMs: number | null;
  /**
   * The reason the room rejects every command the page sends, for a screen that shows a rejection
   * (an answer refused as a duplicate). Without it a command is answered as unavailable.
   */
  readonly commandRejection?: string;
}

/** Time left on a running countdown at the capture. */
const CAPTURE_REMAINING_MS = 25_000;

/** When the Drawbluff fixtures' votes are cast: far enough from the epoch for the page-clock lead. */
const VOTES_CAST_AT_MS = 10 * 60_000;

/**
 * When the untimed steps' 完成编辑 marks land (relay tasks, Drawbluff drawings and answers): well
 * after every step of the test rounds opens, and far enough from the epoch for the page-clock lead.
 */
const READY_MARKED_AT_MS = 10 * 60_000;

/** The room code and host user id `playAvalonTestGame` uses (see its source). */
const AVALON_IDENTITY: FixtureIdentity = { roomCode: 'ABCD', hostUserId: 'host-1' };

/** The seat `playAvalonTestGame` gives the host (`avalonTestSeatUser(0)`). */
const AVALON_HOST_SEAT = 0;

/** The room code and host user id `createEngineGame` uses (see its source). */
const WEREWOLF_IDENTITY: FixtureIdentity = { roomCode: '1234', hostUserId: 'host-uid' };

/** The seat `createEngineGame` gives the host. */
const WEREWOLF_HOST_SEAT = 0;

/**
 * Moves the host into `targetSeat`: the two roster entries trade chairs while identities, roles
 * and every other per-seat fact stay with the seats, so the host views `targetSeat`'s side.
 */
function seatHostAt<TState extends { readonly roster: RosterMap<SeatOccupant> }>(
  state: TState,
  hostSeat: number,
  targetSeat: number,
): TState {
  const host = state.roster[hostSeat];
  const target = state.roster[targetSeat];
  if (host === undefined || host === null || target === undefined || target === null) {
    throw new Error(`[FAIL-FAST] Fixture has no player at seat ${hostSeat} or ${targetSeat}`);
  }
  return {
    ...state,
    roster: {
      ...state.roster,
      [hostSeat]: { ...target, seat: hostSeat },
      [targetSeat]: { ...host, seat: targetSeat },
    },
  };
}

/**
 * Runs `play` with `crypto.getRandomValues` answered from a seeded generator. The Avalon engine
 * deals roles and picks the first leader from Web Crypto (`secureRng`), not from the command's
 * `randomSeed`, so `playAvalonTestGame` alone deals a different table every run.
 */
function withSeededCrypto<T>(seed: string, play: () => T): T {
  const rng = createSeededRng(seed);
  const seeded = <A extends ArrayBufferView | null>(array: A): A => {
    if (!(array instanceof Uint32Array)) {
      throw new Error('[FAIL-FAST] Seeded crypto only answers Uint32Array (secureRng)');
    }
    for (let index = 0; index < array.length; index += 1) {
      array[index] = Math.floor(rng() * 0x100000000);
    }
    return array;
  };
  // An own property shadows `Crypto.prototype.getRandomValues`; deleting it restores the original.
  Object.defineProperty(globalThis.crypto, 'getRandomValues', {
    value: seeded,
    configurable: true,
  });
  try {
    return play();
  } finally {
    Reflect.deleteProperty(globalThis.crypto, 'getRandomValues');
  }
}

/** An Avalon state from `playAvalonTestGame`; the states used here have no countdown. */
function avalonFixture(failedQuests: 'viewing' | 1 | 3, rejectedProposals = 0): RoomFixture {
  return {
    state: avalonState(failedQuests, rejectedProposals),
    identity: AVALON_IDENTITY,
    countdownCaptureAtMs: null,
  };
}

function avalonState(failedQuests: 'viewing' | 1 | 3, rejectedProposals = 0): AvalonState {
  // The seed keys the deal: a table without rejections keeps the deal of its existing shots.
  const seed =
    rejectedProposals === 0
      ? `visual:avalon:${failedQuests}`
      : `visual:avalon:${failedQuests}:rejected:${rejectedProposals}`;
  const state: AvalonState = withSeededCrypto(seed, () =>
    playAvalonTestGame(failedQuests, rejectedProposals),
  );
  if ('deadlineAt' in state.phase && state.phase.deadlineAt !== null) {
    throw new Error(`[FAIL-FAST] Avalon fixture ${state.phase.kind} has a countdown`);
  }
  return state;
}

/** Avalon, five seats, one quest failed: the next leader is nominating (the host's view). */
export function avalonNominationFixture(): RoomFixture {
  return avalonFixture(1);
}

/**
 * Avalon, five seats, one quest failed, then the next team rejected by everyone: the record of
 * round 2 holds a rejected proposal with its per-seat ballots folded (the host's view).
 */
export function avalonRejectedProposalFixture(): RoomFixture {
  return avalonFixture(1, 1);
}

/** Avalon, five seats, three quests failed: the game has ended, its review is available. */
export function avalonEndedFixture(): RoomFixture {
  return avalonFixture(3);
}

/**
 * Avalon, five seats, one quest failed, the next leader nominating, seen by the host seated as the
 * assassin: 刺杀 (the early strike) is on the host's hand.
 */
export function avalonAssassinFixture(): RoomFixture {
  const state = avalonState(1);
  const assassin = Object.entries(state.roles).find(([, role]) => role === 'assassin');
  if (assassin === undefined) throw new Error('[FAIL-FAST] Avalon deal has no assassin');
  return {
    state: seatHostAt(state, AVALON_HOST_SEAT, Number(assassin[0])),
    identity: AVALON_IDENTITY,
    countdownCaptureAtMs: null,
  };
}

/** Avalon, five seats, one quest failed, the next team proposed and its vote open (the host's view). */
export function avalonVoteFixture(): RoomFixture {
  const state = withSeededCrypto('visual:avalon:1', () => playAvalonTestGame(1, 0, 'vote'));
  if (state.phase.kind !== 'vote' || state.phase.deadlineAt !== null) {
    throw new Error(`[FAIL-FAST] Avalon vote fixture found ${state.phase.kind}`);
  }
  return { state, identity: AVALON_IDENTITY, countdownCaptureAtMs: null };
}

/**
 * Avalon, five seats, one quest failed, the next team approved and its quest open, the host on the
 * team (the host's view).
 */
export function avalonQuestFixture(): RoomFixture {
  const state = withSeededCrypto('visual:avalon:1', () => playAvalonTestGame(1, 0, 'quest'));
  if (state.phase.kind !== 'quest' || state.phase.deadlineAt !== null) {
    throw new Error(`[FAIL-FAST] Avalon quest fixture found ${state.phase.kind}`);
  }
  return { state, identity: AVALON_IDENTITY, countdownCaptureAtMs: null };
}

/** Avalon, five seats, just dealt: nobody has viewed a role yet (the host's view). */
export function avalonViewingFixture(): RoomFixture {
  return avalonFixture('viewing');
}

/** Werewolf 预女猎白, twelve seats, first night after the opening narration (the host's view). */
export function werewolfTwelveSeatNightFixture(): RoomFixture {
  const state = createEngineGame('预女猎白').getGameState();
  if (state.nightState?.slice.deadlineMs != null) {
    throw new Error('[FAIL-FAST] Werewolf fixture night step has a countdown');
  }
  return { state, identity: WEREWOLF_IDENTITY, countdownCaptureAtMs: null };
}

function werewolfPresetRoles(presetName: string): readonly RoleId[] {
  const preset = PRESET_TEMPLATES.find((template) => template.name === presetName);
  if (preset === undefined) throw new Error(`[FAIL-FAST] Missing ${presetName} preset`);
  return preset.roles;
}

/** The `presetName` deal with `role` at seat 0, the host's seat, so the host's view is its. */
function werewolfHostAssignment(presetName: string, role: RoleId): ReadonlyMap<number, RoleId> {
  const roles = [...werewolfPresetRoles(presetName)];
  const roleSeat = roles.indexOf(role);
  if (roleSeat < 0) throw new Error(`[FAIL-FAST] ${presetName} has no ${role}`);
  [roles[0], roles[roleSeat]] = [roles[roleSeat]!, roles[0]!];
  return new Map(roles.map((assigned, seat) => [seat, assigned]));
}

/** The first night parked on the seer's check, before (`choosing`) or after (`result`) it. */
function werewolfSeerFixture(stage: 'choosing' | 'result'): RoomFixture {
  const state = createBoardNightState(
    '预女猎白',
    (candidate) => {
      // The drive walks day and night states alike; only the night's seer check is a stop.
      if (candidate.nightState?.slice.current?.stepId !== 'seerCheck') return false;
      const step = getWerewolfViewModel(candidate, { seat: 0, isHost: true }).step;
      if (step === null) throw new Error('[FAIL-FAST] Seat 0 holds the seer but has no seer step');
      return (step.pendingResult !== null) === (stage === 'result');
    },
    {},
    werewolfHostAssignment('预女猎白', 'seer'),
  );
  if (state.nightState === null) {
    throw new Error('[FAIL-FAST] Werewolf seer fixture is not at night');
  }
  if (state.nightState.slice.deadlineMs != null) {
    throw new Error('[FAIL-FAST] Werewolf seer fixture has a countdown');
  }
  return { state, identity: WEREWOLF_IDENTITY, countdownCaptureAtMs: null };
}

/** Werewolf 预女猎白, twelve seats: the host is the seer, choosing whom to check. */
export function werewolfSeerChoosingFixture(): RoomFixture {
  return werewolfSeerFixture('choosing');
}

/** Werewolf 预女猎白, twelve seats: the host is the seer, reading the check's result. */
export function werewolfSeerResultFixture(): RoomFixture {
  return werewolfSeerFixture('result');
}

/**
 * Werewolf 影子复仇者, twelve seats, just dealt with the avenger (the longest role card) at the
 * host's seat: before the host has viewed it (`first`) or after (`review`, everyone else still
 * viewing). No countdown runs while roles are viewed.
 */
export function werewolfAvengerViewingFixture(entrance: 'first' | 'review'): RoomFixture {
  const game = createAssignedEngineGame(
    '影子复仇者',
    werewolfHostAssignment('影子复仇者', 'avenger'),
  );
  if (entrance === 'review') {
    game.dispatchAsSeatOrThrow(
      0,
      { type: 'werewolf.role.viewed', gameSequence: game.getGameState().gameSequence },
      'host views the avenger',
    );
  }
  return { state: game.getGameState(), identity: WEREWOLF_IDENTITY, countdownCaptureAtMs: null };
}

/** Fibking, four seats (the host and three bots), the word 山谷 dealt, nobody has viewed yet. */
export function fibkingViewingFixture(): RoomFixture {
  return {
    state: playFibkingTestRound('viewing'),
    identity: { roomCode: '4321', hostUserId: 'host' },
    countdownCaptureAtMs: null,
  };
}

/** Fibking, the same four seats, the round revealed: everyone may open the public result. */
export function fibkingEndedFixture(): RoomFixture {
  return {
    state: playFibkingTestRound('ended'),
    identity: { roomCode: '4321', hostUserId: 'host' },
    countdownCaptureAtMs: null,
  };
}

/** Fibking, four bots seated and the host watching, the round revealed: the spectator's result. */
export function fibkingSpectatorEndedFixture(): RoomFixture {
  return {
    state: playFibkingTestRound('ended', 'spectating'),
    identity: { roomCode: '4321', hostUserId: 'host' },
    countdownCaptureAtMs: null,
  };
}

/** Secret Hitler, eight seats (the host, 小明 and bots), just dealt, nobody has viewed yet. */
export function secrethitlerViewingFixture(): RoomFixture {
  const state = buildSecrethitlerPhaseStates().get('viewing');
  if (state === undefined) throw new Error('[FAIL-FAST] Secret Hitler round has no viewing state');
  return {
    state,
    identity: { roomCode: '1234', hostUserId: 'host' },
    countdownCaptureAtMs: null,
  };
}

/**
 * Undercover, six seats (the host and five bots), `wordPair` dealt, nobody has viewed
 * yet, with the host at the seat dealt `role`. The deal depends only on the round's seeds, so
 * the seat is read from a round with the host at seat 0 and the round replayed with the host there.
 */
export function undercoverViewingFixture(
  role: UndercoverRole,
  wordPair: UndercoverWordPair,
): RoomFixture {
  const dealt = playUndercoverTestRound('viewing', 0, wordPair);
  if (dealt.phase !== 'viewing') throw new Error(`[FAIL-FAST] Undercover round is ${dealt.phase}`);
  const hostSeat = dealt.round.roles.indexOf(role);
  if (hostSeat < 0) throw new Error(`[FAIL-FAST] Undercover deal has no ${role}`);
  const state = playUndercoverTestRound('viewing', hostSeat, wordPair);
  if (state.phase !== 'viewing' || state.round.roles[hostSeat] !== role) {
    throw new Error(`[FAIL-FAST] Undercover deal moved ${role} off seat ${hostSeat}`);
  }
  return {
    state,
    identity: { roomCode: '1234', hostUserId: 'host' },
    countdownCaptureAtMs: null,
  };
}

/** Werewolf 预女猎白, twelve seats: the host is the witch, deciding on the night's potions. */
export function werewolfWitchFixture(): RoomFixture {
  const state = createBoardNightState(
    '预女猎白',
    (candidate) => candidate.nightState?.slice.current?.stepId === 'witchAction',
    {},
    werewolfHostAssignment('预女猎白', 'witch'),
  );
  if (state.nightState?.slice.deadlineMs != null) {
    throw new Error('[FAIL-FAST] Werewolf witch fixture has a countdown');
  }
  return { state, identity: WEREWOLF_IDENTITY, countdownCaptureAtMs: null };
}

/**
 * Werewolf 盗宝大师, twelve seats, first night on the treasure master's pick of a bottom card (the
 * host in the treasure master's seat): the wolf card is offered but unavailable (aria-disabled,
 * its reason under its label), so the card picker shows both card states.
 */
export function werewolfTreasureMasterFixture(): RoomFixture {
  const state = createBoardNightState(
    '盗宝大师',
    (candidate) => candidate.nightState?.slice.current?.stepId === 'treasureMasterChoose',
  );
  if (state.nightState === null || state.nightState.slice.deadlineMs != null) {
    throw new Error('[FAIL-FAST] Werewolf treasure master fixture is not an untimed night step');
  }
  // The default deal is seeded; read whose step it is rather than fixing the seat here.
  const actorSeats = state.nightState.roles.seatedSeats.filter(
    (seat) => getWerewolfViewModel(state, { seat, isHost: false }).step?.isActor === true,
  );
  const [actorSeat] = actorSeats;
  if (actorSeat === undefined || actorSeats.length !== 1) {
    throw new Error(`[FAIL-FAST] Treasure master step has actors ${actorSeats.join(',')}`);
  }
  const pick = getWerewolfViewModel(state, { seat: actorSeat, isHost: false }).step?.actions.find(
    (action) => action.kind === 'pickCard',
  );
  if (pick?.kind !== 'pickCard' || !pick.cards.some((card) => card.unavailableReason !== null)) {
    throw new Error('[FAIL-FAST] Treasure master fixture offers no unavailable card');
  }
  return {
    state: seatHostAt(state, WEREWOLF_HOST_SEAT, actorSeat),
    identity: WEREWOLF_IDENTITY,
    countdownCaptureAtMs: null,
  };
}

/**
 * The host's closing flow on an ended werewolf room (`createWerewolfHostManagement`): step 1
 * confirms last night's info, step 2 grants the review, step 3 (the review granted to 2号) closes.
 */
type WerewolfClosingStep = 1 | 2 | 3;

/**
 * Werewolf 预女猎白, twelve seats, ended after a real first night, at `step` of the host's closing
 * flow. The ending itself is set on the settled state the way the client review fixtures do
 * (`werewolfNightReview.ts`), with its announcements played. `settled` is the state the game
 * ended on; by default a first night without a sheriff election.
 */
export function werewolfEndedFixture(
  step: WerewolfClosingStep = 3,
  settled: GameState = playBoardNight(werewolfPresetRoles('预女猎白')),
): RoomFixture {
  if (settled.roster[1] === undefined) {
    throw new Error('[FAIL-FAST] Werewolf ended fixture has no player at 2号 to grant');
  }
  const state: GameState = {
    ...settled,
    status: GameStatus.Ended,
    lastNightInfoConfirmed: step > 1,
    nightReviewAllowedSeats: step === 3 ? [1] : [],
    // The ending's announcements have played; an ended room with a queued batch would open on
    // the audio-resume prompt instead of the closing panel.
    isAudioPlaying: false,
    pendingAudioEffects: [],
  };
  return { state, identity: WEREWOLF_IDENTITY, countdownCaptureAtMs: null };
}

/**
 * `roles` (预女猎白 by default) with the sheriff election on, after a quiet first night (nobody
 * dies) and its announcements, so the day opens on the election's registration.
 */
function werewolfSheriffDay(
  roles: readonly RoleId[] = werewolfPresetRoles('预女猎白'),
): EngineGame {
  const game = playBoardNightGame(roles, {
    isQuiet: true,
    rules: { isSheriffElectionEnabled: true },
  });
  finishWerewolfNarration(game);
  if (game.getGameState().sheriffElection?.phase !== 'registration') {
    throw new Error('[FAIL-FAST] Werewolf sheriff fixture day did not open on registration');
  }
  return game;
}

function finishWerewolfNarration(game: EngineGame): void {
  while (game.getGameState().isAudioPlaying) game.acknowledgePendingAudioOrThrow('narration');
}

/** 2号 and 3号 run, the host closes registration and speeches: the first vote is open. */
function openWerewolfSheriffFirstVote(game: EngineGame): void {
  for (const seat of [1, 2]) {
    game.dispatchAsSeatOrThrow(seat, { type: 'werewolf.sheriff.register' }, `seat ${seat} runs`);
  }
  for (const title of ['end registration', 'end speeches']) {
    game.dispatchAsHostOrThrow({ type: 'werewolf.sheriff.advance' }, title);
    finishWerewolfNarration(game);
  }
  if (game.getGameState().sheriffElection?.phase !== 'firstVote') {
    throw new Error('[FAIL-FAST] Werewolf sheriff fixture did not reach the first vote');
  }
}

/**
 * Werewolf 预女猎白, twelve seats, the sheriff election's first vote between 2号 and 3号, nobody
 * has voted yet (so no settle countdown is armed): the host has yet to vote.
 */
export function werewolfSheriffVoteFixture(): RoomFixture {
  const game = werewolfSheriffDay();
  openWerewolfSheriffFirstVote(game);
  return { state: game.getGameState(), identity: WEREWOLF_IDENTITY, countdownCaptureAtMs: null };
}

/**
 * Werewolf 预女猎白, twelve seats, ended at step 3 after a sheriff election 2号 won 6–2 in the
 * first vote: the lookup bar holds all five cells (identity, 昨夜信息, 警长详情, review, 本局配置).
 */
export function werewolfSheriffEndedFixture(): RoomFixture {
  const game = werewolfSheriffDay();
  openWerewolfSheriffFirstVote(game);
  // Every voter votes (the settle countdown arms once the last ballot is in): 2号 wins 6–2.
  const ballots: readonly (readonly [number, number | null])[] = [
    ...[0, 3, 4, 5, 6, 7].map((seat) => [seat, 1] as const),
    [8, 2],
    [9, 2],
    [10, null],
    [11, null],
  ];
  for (const [seat, targetSeat] of ballots) {
    game.dispatchAsSeatOrThrow(
      seat,
      { type: 'werewolf.sheriff.vote', targetSeat },
      `seat ${seat} votes`,
    );
  }
  settleWerewolfSheriffElection(game);
  return werewolfEndedFixture(3, game.getGameState());
}

/** Runs out each settle countdown until the election completes. */
function settleWerewolfSheriffElection(game: EngineGame): void {
  for (let settle = 0; settle < 4; settle += 1) {
    const election = game.getGameState().sheriffElection;
    if (election === undefined) throw new Error('[FAIL-FAST] The sheriff election vanished');
    if (election.phase === 'completed') return;
    if (!('deadline' in election) || election.deadline === undefined) {
      throw new Error(`[FAIL-FAST] Sheriff election ${election.phase} has no countdown to run out`);
    }
    game.dispatchSystemOrThrow({ type: 'werewolf.phase.settleExpired' }, 'countdown ends', {
      nowMs: election.deadline,
    });
    finishWerewolfNarration(game);
  }
  throw new Error('[FAIL-FAST] The sheriff election did not complete');
}

/** 预女猎白 with the masked man in a villager's chair, at the host's seat 0. */
function werewolfMaskedManRoles(): readonly RoleId[] {
  const roles = [...werewolfPresetRoles('预女猎白')];
  const villagerSeat = roles.indexOf('villager');
  if (villagerSeat < 0) throw new Error('[FAIL-FAST] 预女猎白 has no villager');
  roles.splice(villagerSeat, 1);
  return ['maskedMan', ...roles];
}

/**
 * Werewolf, twelve seats (the masked man at the host's seat), ended at step 3 after a real first
 * night: the masked man's 查看负伤状态 is a plain secondary key of the upper tier (用户 2026-12-05).
 */
export function werewolfMaskedManEndedFixture(): RoomFixture {
  return werewolfEndedFixture(3, playBoardNight(werewolfMaskedManRoles()));
}

/**
 * Werewolf, twelve seats (the masked man at the host's seat), the day after a quiet first night
 * with the sheriff election on registration and last night's info published: the masked man's
 * 查看负伤状态 stands tonal in the upper tier beside 报名上警 (用户 2026-12-05 19:46/20:00).
 */
export function werewolfMaskedManSheriffDayFixture(): RoomFixture {
  const game = werewolfSheriffDay(werewolfMaskedManRoles());
  game.dispatchAsHostOrThrow(
    { type: 'werewolf.lastNightInfo.confirm', gameSequence: game.getGameState().gameSequence },
    'publish last night',
  );
  return { state: game.getGameState(), identity: WEREWOLF_IDENTITY, countdownCaptureAtMs: null };
}

/** The room code and host user id `buildSecrethitlerTestLobby` uses (see its source). */
const SECRETHITLER_IDENTITY: FixtureIdentity = { roomCode: '1234', hostUserId: 'host' };

/** The seat the Secret Hitler fixture lobby gives the host (`buildSecrethitlerTestLobby`). */
const SECRETHITLER_HOST_SEAT = 0;

/**
 * A Secret Hitler state seen by the host, who must be the phase's actor: when the actor sits
 * elsewhere, the two roster entries trade chairs (identities stay with the seats), so the host
 * views the actor's seat. The states used here have no countdown. Their announcements count as
 * played (as in `werewolfEndedFixture`): a queued batch would open the room on the audio-resume
 * prompt instead of the phase's dialog.
 */
function secrethitlerFixture(played: SecrethitlerState, actorSeat: number): RoomFixture {
  if ('deadlineAt' in played.phase && played.phase.deadlineAt !== null) {
    throw new Error(`[FAIL-FAST] Secret Hitler fixture ${played.phase.kind} has a countdown`);
  }
  const state: SecrethitlerState = { ...played, isAudioPlaying: false, pendingAudioEffects: [] };
  if (actorSeat === SECRETHITLER_HOST_SEAT) {
    return { state, identity: SECRETHITLER_IDENTITY, countdownCaptureAtMs: null };
  }
  return {
    state: seatHostAt(state, SECRETHITLER_HOST_SEAT, actorSeat),
    identity: SECRETHITLER_IDENTITY,
    countdownCaptureAtMs: null,
  };
}

function secrethitlerPhaseState(
  kind: 'executive' | 'voting' | 'legislativePresident',
): SecrethitlerState {
  const state = buildSecrethitlerPhaseStates().get(kind);
  if (state === undefined) throw new Error(`[FAIL-FAST] Secret Hitler round never reached ${kind}`);
  return state;
}

/**
 * Secret Hitler, eight seats, the first executive power, seen by the host as the president: a
 * directed power picks its target straight on the seats (no key opens the choice).
 */
export function secrethitlerExecutiveFixture(): RoomFixture {
  const state = secrethitlerPhaseState('executive');
  if (state.phase.kind !== 'executive' || state.phase.power === 'policyPeek') {
    throw new Error(`[FAIL-FAST] Expected a directed executive power, got ${state.phase.kind}`);
  }
  return secrethitlerFixture(state, state.phase.presidentSeat);
}

/** Secret Hitler, eight seats, the first government's ballot: the host's secret vote is open. */
export function secrethitlerVotingFixture(): RoomFixture {
  return secrethitlerFixture(secrethitlerPhaseState('voting'), SECRETHITLER_HOST_SEAT);
}

/** Secret Hitler, eight seats, the first president's hand: the host discards one policy. */
export function secrethitlerLegislativeFixture(): RoomFixture {
  const state = secrethitlerPhaseState('legislativePresident');
  if (state.phase.kind !== 'legislativePresident') {
    throw new Error(`[FAIL-FAST] Expected legislativePresident, got ${state.phase.kind}`);
  }
  return secrethitlerFixture(state, state.phase.presidentSeat);
}

/** Secret Hitler, six seats, the third fascist policy enacted: the host holds 政策预览. */
export function secrethitlerPolicyPeekFixture(): RoomFixture {
  const state = playSecrethitlerToPolicyPeek();
  if (state.phase.kind !== 'executive') {
    throw new Error(
      `[FAIL-FAST] Expected the policy-peek executive phase, got ${state.phase.kind}`,
    );
  }
  return secrethitlerFixture(state, state.phase.presidentSeat);
}

function drawingCaptureAt(deadlineAt: number | null): number {
  if (deadlineAt === null) throw new Error('[FAIL-FAST] DrawGuess drawing has no countdown');
  return deadlineAt - CAPTURE_REMAINING_MS;
}

const DRAWGUESS_HOST = 'host-1';
const DRAWGUESS_SECOND_PLAYER = 'u1';
/** A third person at the table, seated at 2 when a fixture needs a guesser with a chosen name. */
const DRAWGUESS_THIRD_PLAYER = 'u2';
const DRAWGUESS_WORDS = [
  { word: '大熊猫', pinyinInitials: 'd x m' },
  { word: '火锅', pinyinInitials: 'h g' },
  { word: '风筝', pinyinInitials: 'f z' },
] as const;

/**
 * DrawGuess, four seats (the host, 小雨 and two bots), played to the first turn someone other than
 * the host draws and parked in its drawing phase. The host's own turns run out and settle on the
 * way: a host drawer's round end files the host's drawing, which a fixture room cannot take. With
 * `thirdPlayerName`, seat 2 is a person by that name instead of a bot.
 */
function playDrawGuessToFirstGuessingTurn(numberOfPlayers = 4, thirdPlayerName?: string) {
  const game = createEngineDriver(drawGuessEngine, {
    config: { ...DEFAULT_DRAWGUESS_CONFIG, numberOfPlayers },
    // A fixed instant in the app's own era, since the page clock is set to the fixture's time.
    create: { roomCode: 'ABCD', hostUserId: DRAWGUESS_HOST, nowMs: Date.UTC(2026, 0, 1) },
    rejectDomainRejections: true,
  });
  // Read through a function: a command changes the phase, which TypeScript cannot see.
  const current = () => game.state;
  const thirdIsPerson = thirdPlayerName !== undefined;
  const asSeat = (command: DrawGuessCommand, seat: number) => {
    if (seat === 2 && thirdIsPerson) return game.send(command, DRAWGUESS_THIRD_PLAYER, null);
    return game.send(
      command,
      seat === 1 ? DRAWGUESS_SECOND_PLAYER : DRAWGUESS_HOST,
      seat <= 1 ? null : seat,
    );
  };
  const asSystem = (command: DrawGuessCommand) =>
    game.sendAs(command, game.systemContext('effect:visual'));
  /** Lets the current timed phase run out and settles it. */
  const expire = (kind: 'drawing' | 'roundEnd') => {
    const phase = current().phase;
    if (phase.kind !== kind || phase.deadlineAt === null) {
      throw new Error(`[FAIL-FAST] DrawGuess expected a timed ${kind}, got ${phase.kind}`);
    }
    game.setNow(phase.deadlineAt);
    asSystem({ type: 'drawguess.phase.settleExpired' });
  };

  asSeat({ type: 'room.seat.take', seat: 0, profile: { displayName: '阿杰' } }, 0);
  asSeat({ type: 'room.seat.take', seat: 1, profile: { displayName: '小雨' } }, 1);
  if (thirdPlayerName !== undefined) {
    asSeat({ type: 'room.seat.take', seat: 2, profile: { displayName: thirdPlayerName } }, 2);
  }
  asSeat({ type: 'room.seat.fillBots' }, 0);
  asSeat({ type: 'drawguess.game.begin' }, 0);
  for (let turnIndex = 0; current().phase.kind === 'wordSelect'; turnIndex += 1) {
    asSystem({
      type: 'drawguess.words.dealt',
      gameSequence: current().gameSequence,
      turnIndex,
      choices: [...DRAWGUESS_WORDS],
    });
    const dealt = current().phase;
    if (dealt.kind !== 'wordSelect') {
      throw new Error(`[FAIL-FAST] DrawGuess turn ${turnIndex} dealt no words`);
    }
    asSeat(
      {
        type: 'drawguess.word.choose',
        word: DRAWGUESS_WORDS[0].word,
        phaseRevision: current().phaseRevision,
        turnIndex,
      },
      dealt.drawerSeat,
    );
    const drawing = current().phase;
    if (drawing.kind !== 'drawing') {
      throw new Error(`[FAIL-FAST] DrawGuess expected drawing, got ${drawing.kind}`);
    }
    if (dealt.drawerSeat !== 0) {
      return { game, current, asSeat, asSystem, expire, turnIndex, drawing };
    }
    expire('drawing');
    expire('roundEnd');
  }
  throw new Error(`[FAIL-FAST] DrawGuess reached ${current().phase.kind} before a guessing turn`);
}

/** Two wrong guesses as long as players write them, for the guess log's narrowest row. */
export const DRAWGUESS_LONG_WRONG_GUESSES = [
  '一只戴着墨镜晒太阳的大熊猫',
  '黑白相间的胖胖小狗熊',
] as const;

/** Thirty characters, the nickname limit, for the guesser in a DrawGuess worst case. */
export const DRAWGUESS_MAX_NAME = '春眠不觉晓处处闻啼鸟夜来风雨声花落知多少白日依山尽黄河入海流';

/** Eight wrong guesses as long as players write them: a full guess log in a ten-seat room. */
export const DRAWGUESS_EIGHT_LONG_WRONG_GUESSES = [
  '一只戴着墨镜晒太阳的大熊猫',
  '黑白相间的胖胖小狗熊在吃竹子',
  '是不是动物园里排队拍照的游客',
  '奶牛',
  '一个熊猫抱着一根超级长的竹子睡午觉',
  '斑马',
  '国宝在四川吃火锅',
  '戴眼罩的胖子',
] as const;

/**
 * DrawGuess, four seats unless `numberOfPlayers` says otherwise: the first turn someone other than
 * the host draws, the host answering. With `hostReaction`, the host has already sent the drawer
 * that reaction. With `wrongGuesses`, the guessers from seat 2 on have each sent one, in order,
 * before the host answers. With `thirdPlayerName`, seat 2 is a person by that name.
 */
export function drawGuessAnsweringFixture({
  hostReaction,
  wrongGuesses = [],
  numberOfPlayers = 4,
  thirdPlayerName,
}: {
  readonly hostReaction?: DrawGuessReaction;
  readonly wrongGuesses?: readonly string[];
  readonly numberOfPlayers?: number;
  readonly thirdPlayerName?: string;
} = {}): RoomFixture {
  const { game, current, asSeat, turnIndex, drawing } = playDrawGuessToFirstGuessingTurn(
    numberOfPlayers,
    thirdPlayerName,
  );
  const guessers = Array.from({ length: numberOfPlayers - 2 }, (_, index) => index + 2).filter(
    (seat) => seat !== drawing.drawerSeat,
  );
  wrongGuesses.forEach((text, index) => {
    const seat = guessers[index];
    if (seat === undefined) {
      throw new Error(`[FAIL-FAST] DrawGuess has ${guessers.length} guessers from seat 2 on`);
    }
    game.advance(4000);
    asSeat(
      { type: 'drawguess.guess.submit', text, phaseRevision: current().phaseRevision, turnIndex },
      seat,
    );
  });
  if (hostReaction !== undefined) {
    asSeat(
      {
        type: 'drawguess.reaction.send',
        reaction: hostReaction,
        phaseRevision: current().phaseRevision,
        turnIndex,
      },
      0,
    );
  }
  return {
    state: current(),
    identity: { roomCode: 'ABCD', hostUserId: DRAWGUESS_HOST },
    countdownCaptureAtMs: drawingCaptureAt(drawing.deadlineAt),
  };
}

/**
 * DrawGuess, four seats (the host, 小雨 and two bots): the first turn someone other than the host
 * draws, settled with two of the three guessers right, parked at its round end, so the host sees
 * this round's board (本轮得分) with the drawer paid and the final drawing filed. With
 * `hostReaction`, the host (a guesser) has then sent the drawer that reaction. With
 * `viewer: 'drawer'`, the page is the drawer (小雨, seat 1), who cannot react to their own drawing.
 */
export function drawGuessRoundEndFixture({
  hostReaction,
  viewer = 'host',
}: {
  readonly hostReaction?: DrawGuessReaction;
  readonly viewer?: 'host' | 'drawer';
} = {}): RoomFixture {
  const { game, current, asSeat, asSystem, expire, turnIndex, drawing } =
    playDrawGuessToFirstGuessingTurn();
  const word = DRAWGUESS_WORDS[0].word;
  const guessers = [0, 1, 2, 3].filter((candidate) => candidate !== drawing.drawerSeat);
  // The guessers answer one after another, so the round's points differ by order; the last one
  // misses, so the drawer keeps this round's points.
  for (const seat of guessers.slice(0, -1)) {
    game.advance(4000);
    asSeat(
      {
        type: 'drawguess.guess.submit',
        text: word,
        phaseRevision: current().phaseRevision,
        turnIndex,
      },
      seat,
    );
  }
  expire('drawing');
  // The drawer files the final drawing; the test serves its media with a fixed image.
  asSeat({ type: 'drawguess.drawing.reserve' }, drawing.drawerSeat);
  const reserved = current().phase;
  if (reserved.kind !== 'roundEnd' || reserved.reservation === null) {
    throw new Error('[FAIL-FAST] DrawGuess round end has no drawing reservation');
  }
  asSystem({
    type: 'drawguess.drawing.committed',
    turnIndex,
    submissionId: reserved.reservation.submissionId,
    objectKey: `drawguess/visual/turn-${turnIndex}.png`,
    byteLength: 2048,
    sha256: 'a'.repeat(64),
  });
  const roundEnd = current().phase;
  if (roundEnd.kind !== 'roundEnd' || roundEnd.pngEntry === null) {
    throw new Error(`[FAIL-FAST] DrawGuess expected a filed roundEnd, got ${roundEnd.kind}`);
  }
  if (viewer === 'drawer' && drawing.drawerSeat !== 1) {
    throw new Error(
      `[FAIL-FAST] DrawGuess drawer view needs 小雨 (seat 1) drawing, got ${drawing.drawerSeat}`,
    );
  }
  if (hostReaction !== undefined) {
    asSeat(
      {
        type: 'drawguess.reaction.send',
        reaction: hostReaction,
        phaseRevision: current().phaseRevision,
        turnIndex,
      },
      0,
    );
  }
  return {
    state: current(),
    identity: {
      roomCode: 'ABCD',
      hostUserId: DRAWGUESS_HOST,
      ...(viewer === 'drawer' && { viewerUserId: DRAWGUESS_SECOND_PLAYER }),
    },
    countdownCaptureAtMs: game.now(),
  };
}

/**
 * DrawGuess, four seats, a whole game played (`playDrawGuessTestGame`: the first turns guessed in
 * order, the rest passed), parked at its end, so the host sees the final ranking.
 */
export function drawGuessEndedFixture(): RoomFixture {
  return {
    state: playDrawGuessTestGame([
      { guessers: [1, 2], filesDrawing: false },
      { guessers: [0, 3], filesDrawing: false },
      { guessers: [3], filesDrawing: false },
    ]),
    identity: { roomCode: 'ABCD', hostUserId: DRAWGUESS_HOST },
    countdownCaptureAtMs: null,
  };
}

/** The room code and host user id `buildDecryptoTestLobby` uses (see its source). */
const DECRYPTO_IDENTITY: FixtureIdentity = { roomCode: '1234', hostUserId: 'host' };

/**
 * Decrypto, four seats, round 2 open after a played round 1, at clue writing: the host's view
 * (the clue screen when the host writes this round, otherwise the waiting screen), each with the
 * team's past-clue board of round 1.
 */
export function decryptoRoundTwoFixture(): RoomFixture {
  return decryptoHostFixture(decryptoRoundTwoState());
}

function decryptoRoundTwoState(): DecryptoState {
  const roundOne = buildDecryptoRoundCompleteTestGame(buildDecryptoTestLobby());
  const state: DecryptoState = driveDecryptoTestCommand(roundOne, {
    type: 'decrypto.reveal.continue',
    gameSequence: roundOne.gameSequence,
  });
  if (state.phase.kind !== 'playing' || state.phase.game.round !== 2) {
    throw new Error('[FAIL-FAST] Decrypto fixture did not open round 2');
  }
  return state;
}

/**
 * Decrypto's room sends each viewer a projection (the worker module's projectStateForUser):
 * serve the host's view, as the room would. No Decrypto step served here runs a countdown.
 */
function decryptoHostFixture(state: DecryptoState): RoomFixture {
  return {
    state: projectDecryptoStateForUser(state, DECRYPTO_IDENTITY.hostUserId),
    identity: DECRYPTO_IDENTITY,
    countdownCaptureAtMs: null,
  };
}

/** The seat the host holds in a Decrypto fixture state. */
function decryptoHostSeat(state: DecryptoState): number {
  const seat = Object.values(state.roster).find(
    (occupant) => occupant != null && 'userId' in occupant && occupant.userId === state.hostUserId,
  )?.seat;
  if (seat === undefined) throw new Error('[FAIL-FAST] Decrypto fixture has no seated host');
  return seat;
}

/**
 * Takes the host out of the roster: its seat becomes a bot, as `room.seat.fillBots` seats one,
 * so the host watches as a spectator (the projection's `viewerSeat === null`).
 */
function unseatHost(state: DecryptoState): DecryptoState {
  const seat = decryptoHostSeat(state);
  return { ...state, roster: { ...state.roster, [seat]: botSeatOccupant(seat) } };
}

/**
 * The room as the host sees it from `seat` (moved there with `seatHostAt`), or as a spectator for
 * null: Decrypto's room sends each viewer a projection (the worker module's projectStateForUser).
 */
function decryptoViewFrom(state: DecryptoState, seat: number | null): RoomFixture {
  const hostSeat = decryptoHostSeat(state);
  const viewed =
    seat === null
      ? unseatHost(state)
      : seat === hostSeat
        ? state
        : seatHostAt(state, hostSeat, seat);
  return {
    state: projectDecryptoStateForUser(viewed, DECRYPTO_IDENTITY.hostUserId),
    identity: DECRYPTO_IDENTITY,
    countdownCaptureAtMs: null,
  };
}

/** Clue writing of a table's open round, from the blue encryptor's seat. */
export function decryptoEncryptFixture({
  data,
}: {
  readonly data: DecryptoPastClueGroup;
}): RoomFixture {
  const state = buildDecryptoRoundsTestGame(
    buildDecryptoTestLobby(),
    DECRYPTO_PAST_CLUE_DATA[data],
    {
      stopAt: 'encrypt',
    },
  );
  return decryptoViewFrom(state, decryptoTestSeat(state, 'blue', 'encryptor'));
}

/**
 * Decoding a table's open round from `viewerTeam`'s decoder seat. `used` is not state: it is the
 * number keys the screenshot test presses before the capture, handed back unchanged.
 */
export function decryptoDecodeFixture({
  data,
  viewerTeam = 'blue',
  used = [],
}: {
  readonly data: DecryptoPastClueGroup;
  readonly viewerTeam?: DecryptoTeam;
  readonly used?: readonly number[];
}): RoomFixture & { readonly used: readonly number[] } {
  const state = buildDecryptoRoundsTestGame(
    buildDecryptoTestLobby(),
    DECRYPTO_PAST_CLUE_DATA[data],
    {
      stopAt: 'guess',
    },
  );
  return { ...decryptoViewFrom(state, decryptoTestSeat(state, viewerTeam, 'decoder')), used };
}

/** Intercepting a table's open round: `viewerTeam`'s decoder has decoded and intercepts next. */
export function decryptoInterceptFixture({
  data,
  viewerTeam = 'blue',
}: {
  readonly data: DecryptoPastClueGroup;
  readonly viewerTeam?: DecryptoTeam;
}): RoomFixture {
  const state = buildDecryptoRoundsTestGame(
    buildDecryptoTestLobby(),
    DECRYPTO_PAST_CLUE_DATA[data],
    {
      stopAt: 'guess',
      submitDecodeFor: viewerTeam,
    },
  );
  return decryptoViewFrom(state, decryptoTestSeat(state, viewerTeam, 'decoder'));
}

/**
 * A spectator at round 8 of `typical`, purple's part of the step already submitted (its clues at
 * `encrypt`; its decode and interception at `guess`), so the two team cards show both states.
 */
export function decryptoSpectatorFixture({
  step,
}: {
  readonly step: 'encrypt' | 'guess';
}): RoomFixture {
  const data = DECRYPTO_PAST_CLUE_DATA.typical;
  let state = buildDecryptoRoundsTestGame(buildDecryptoTestLobby(), data, { stopAt: step });
  if (step === 'encrypt') {
    state = submitDecryptoTestAsSeat(state, decryptoTestSeat(state, 'purple', 'encryptor'), {
      type: 'decrypto.clues.submit',
      gameSequence: state.gameSequence,
      round: playingRound(state),
      clues: data.current.purple.clues,
    });
  } else {
    const decoder = decryptoTestSeat(state, 'purple', 'decoder');
    state = submitDecryptoTestAsSeat(state, decoder, {
      type: 'decrypto.guess.submit',
      kind: 'decode',
      gameSequence: state.gameSequence,
      round: playingRound(state),
      guess: data.current.purple.code,
    });
    state = submitDecryptoTestAsSeat(state, decoder, {
      type: 'decrypto.guess.submit',
      kind: 'intercept',
      gameSequence: state.gameSequence,
      round: playingRound(state),
      guess: DECRYPTO_TYPICAL_PURPLE_INTERCEPT,
    });
  }
  if (state.phase.kind !== 'playing' || state.phase.game.step !== step) {
    throw new Error(`[FAIL-FAST] Decrypto spectator fixture left the ${step} step`);
  }
  return decryptoViewFrom(state, null);
}

/** Purple's round-8 interception of blue's 1-3-2 in the samples (a miss). */
const DECRYPTO_TYPICAL_PURPLE_INTERCEPT = [2, 1, 3] as const;

/** The blue encryptor waiting while the decoders answer round 8 of `typical`. */
export function decryptoWaitingFixture(): RoomFixture {
  const state = buildDecryptoRoundsTestGame(
    buildDecryptoTestLobby(),
    DECRYPTO_PAST_CLUE_DATA.typical,
    {
      stopAt: 'guess',
    },
  );
  return decryptoViewFrom(state, decryptoTestSeat(state, 'blue', 'encryptor'));
}

/** The tiebreak's writing after a table that ends level, from the host's (blue) seat. */
export function decryptoTiebreakFixture({
  data,
}: {
  readonly data: 'tiebreakRound2' | 'tiebreakRound8';
}): RoomFixture {
  const state = buildDecryptoRoundsTestGame(
    buildDecryptoTestLobby(),
    DECRYPTO_PAST_CLUE_DATA[data],
    {
      stopAt: 'tiebreakSubmit',
    },
  );
  return decryptoViewFrom(state, decryptoHostSeat(state));
}

/**
 * A round's reveal or result from the host's seat: round 1 at its reveal's first stage or settled,
 * or round 2 settled with interception rows (a seated player's view:
 * `decryptoRoundResultPlayerFixture`).
 */
export function decryptoRoundResultFixture({
  data = 'roundOneResult',
  stopAt = 'continue',
}: {
  readonly data?: 'roundOneResult' | 'roundTwoResult';
  readonly stopAt?: 'reveal' | 'continue';
} = {}): RoomFixture {
  const state = buildDecryptoRoundsTestGame(
    buildDecryptoTestLobby(),
    DECRYPTO_PAST_CLUE_DATA[data],
    {
      stopAt,
    },
  );
  return decryptoViewFrom(state, decryptoHostSeat(state));
}

/**
 * Round 1 settled, as the lobby's second person (`buildDecryptoTestLobby`'s 小明) sees it from its
 * own seat: a seated player who is not the host, waiting for the host to open round 2. Serve it to
 * a page whose user joined another context's room and took a seat (`viewerUserId`).
 */
export function decryptoRoundResultPlayerFixture(): RoomFixture {
  const state = buildDecryptoRoundsTestGame(
    buildDecryptoTestLobby(),
    DECRYPTO_PAST_CLUE_DATA.roundOneResult,
    { stopAt: 'continue' },
  );
  const viewerUserId = decryptoGuestUserId(state);
  return {
    state: projectDecryptoStateForUser(state, viewerUserId),
    identity: { ...DECRYPTO_IDENTITY, viewerUserId },
    countdownCaptureAtMs: null,
  };
}

/** The user id of the lobby's second person, the one seated person who is not the host. */
function decryptoGuestUserId(state: DecryptoState): string {
  for (const occupant of Object.values(state.roster)) {
    if (occupant != null && 'userId' in occupant && occupant.userId !== state.hostUserId) {
      return occupant.userId;
    }
  }
  throw new Error('[FAIL-FAST] Decrypto fixture has no second person');
}

/** The ended game after the round-2 tiebreak, blue winning 2:1 (the host's view). */
export function decryptoEndedFixture(): RoomFixture {
  return decryptoEndedFrom({
    blue: [true, true, false, false],
    purple: [true, false, false, false],
  });
}

/** The ended game after the round-2 tiebreak judged level: a shared outcome. */
export function decryptoSharedEndedFixture(): RoomFixture {
  return decryptoEndedFrom({
    blue: [true, false, false, false],
    purple: [true, false, false, false],
  });
}

function decryptoEndedFrom(
  judgements: Parameters<typeof settleDecryptoTestTiebreak>[1],
): RoomFixture {
  const tiebreak = buildDecryptoRoundsTestGame(
    buildDecryptoTestLobby(),
    DECRYPTO_PAST_CLUE_DATA.tiebreakRound2,
    { stopAt: 'tiebreakSubmit' },
  );
  const state = settleDecryptoTestTiebreak(tiebreak, judgements);
  return decryptoViewFrom(state, decryptoHostSeat(state));
}

/**
 * Clue writing at round 8 of `typical` from the blue decoder's seat (the host's own seat), where
 * the blue encryptor is a bot the host can take over from the roster sheet: the takeover screens
 * read the bot's private view over HTTP, which the screenshot test answers or holds.
 */
export function decryptoTakeoverFixture(): RoomFixture & { readonly botSeat: number } {
  const state = buildDecryptoRoundsTestGame(
    buildDecryptoTestLobby(),
    DECRYPTO_PAST_CLUE_DATA.typical,
    {
      stopAt: 'encrypt',
    },
  );
  const botSeat = decryptoTestSeat(state, 'blue', 'encryptor');
  const occupant = state.roster[botSeat];
  if (occupant == null || 'userId' in occupant) {
    throw new Error(`[FAIL-FAST] Decrypto takeover fixture expects a bot encryptor at ${botSeat}`);
  }
  return { ...decryptoViewFrom(state, decryptoTestSeat(state, 'blue', 'decoder')), botSeat };
}

/**
 * Decrypto round 2, both teams' clues in: the host decodes its own team's clues (`decode`), or,
 * its decode handed in, intercepts the other team's (`intercept`); the number keys carry the
 * team colour of the clues they answer.
 */
export function decryptoGuessFixture(kind: 'decode' | 'intercept'): RoomFixture {
  const state = submitDecryptoTestClues(decryptoRoundTwoState());
  if (kind === 'decode') return decryptoHostFixture(state);
  if (state.phase.kind !== 'playing') throw new Error('[FAIL-FAST] Decrypto guess step ended');
  const game = state.phase.game;
  const hostSeat = decryptoHostSeat(state);
  const hostTeam = game.assignments[hostSeat];
  if (hostTeam === undefined) throw new Error('[FAIL-FAST] Decrypto host seat has no team');
  return decryptoHostFixture(
    submitDecryptoTestAsSeat(state, hostSeat, {
      type: 'decrypto.guess.submit',
      kind: 'decode',
      gameSequence: state.gameSequence,
      round: game.round,
      guess: game.codes[hostTeam],
    }),
  );
}

/**
 * Decrypto's tiebreak, both teams' four guesses in: the host judges the first team's answers
 * (`first`), or, that judgement handed in, the second team's (`second`).
 */
export function decryptoTiebreakJudgeFixture(turn: 'first' | 'second'): RoomFixture {
  const state = buildDecryptoTiebreakTestGame(buildDecryptoTestLobby());
  if (turn === 'first') return decryptoHostFixture(state);
  return decryptoHostFixture(
    driveDecryptoTestCommand(state, {
      type: 'decrypto.tiebreak.judge',
      team: 'blue',
      correct: [true, true, false, false],
    }),
  );
}

/** The room code and host user id `buildSpotmatchTestLobby` uses (see its source). */
const SPOTMATCH_IDENTITY: FixtureIdentity = { roomCode: '1234', hostUserId: 'host' };

/**
 * 一眼成对, four seats, the first round dealt (the host's view), with a symbol of the host's own
 * card that the central card does not show: the one key the capture presses.
 */
export function spotmatchPlayingFixture(): RoomFixture & { readonly ownOnlySymbolId: number } {
  const state = startSpotmatchTestGame(buildSpotmatchTestLobby());
  const round = state.round;
  const top = round?.players[0]?.top;
  if (round == null || top == null) {
    throw new Error('[FAIL-FAST] Spotmatch fixture dealt the host no card');
  }
  const ownOnlySymbolId = top.symbols.find((symbol) => !round.central.symbols.includes(symbol));
  if (ownOnlySymbolId === undefined) {
    throw new Error('[FAIL-FAST] Spotmatch fixture card shares every symbol with the centre');
  }
  return {
    state: projectSpotmatchStateForUser(state, SPOTMATCH_IDENTITY.hostUserId),
    identity: SPOTMATCH_IDENTITY,
    countdownCaptureAtMs: null,
    ownOnlySymbolId,
  };
}

/** 一眼成对, four seats, a round played to its end (the host's view): the final ranking. */
export function spotmatchEndedFixture(): RoomFixture {
  const state = endSpotmatchTestGame(startSpotmatchTestGame(buildSpotmatchTestLobby()));
  return {
    state: projectSpotmatchStateForUser(state, SPOTMATCH_IDENTITY.hostUserId),
    identity: SPOTMATCH_IDENTITY,
    countdownCaptureAtMs: null,
  };
}

/** The room code and host user id `playStoryRelayTestRound` uses (see its source). */
const STORY_RELAY_IDENTITY: FixtureIdentity = { roomCode: 'ABCD', hostUserId: 'host-1' };

/**
 * Story Relay, four seats, the second relay step open: each seat writes on from the previous
 * passage, shown in its fold above the editor (the host's view). Writing is untimed.
 */
export function storyRelaySecondStepFixture(): RoomFixture {
  return {
    state: playStoryRelayTestRound({ stopAt: { stepIndex: 1, phase: 'answering' } }),
    identity: STORY_RELAY_IDENTITY,
    countdownCaptureAtMs: null,
  };
}

/** The room code and host user id `playPictionaryTestRound` uses (see its source). */
const PICTIONARY_IDENTITY: FixtureIdentity = { roomCode: 'ABCD', hostUserId: 'host-1' };

/**
 * 画画接龙, four seats, the third relay step open: each seat guesses the drawing handed on to it
 * (the host's view). The step is untimed. The drawing itself is protected media the worker serves
 * per entry; the test answers that request with a fixed image.
 */
export function pictionaryGuessStepFixture(): RoomFixture {
  return {
    state: playPictionaryTestRound({ stopAt: { stepIndex: 2, phase: 'answering' } }),
    identity: PICTIONARY_IDENTITY,
    countdownCaptureAtMs: null,
  };
}

/** Time left on a short countdown at the capture (5-second transition and gallery item). */
const CAPTURE_SHORT_REMAINING_MS = 3_000;

/** The last relay step of the four-seat test rounds (four steps, one per seat). */
const RELAY_TEST_LAST_STEP = 3;

/** A relay fixture whose countdown is captured `remainingMs` before its deadline. */
function relayFixture(
  state: BaseGameState<string> & { readonly deadlineAt: number | null },
  identity: FixtureIdentity,
  remainingMs: number,
): RoomFixture {
  return {
    state,
    identity,
    countdownCaptureAtMs: state.deadlineAt === null ? null : state.deadlineAt - remainingMs,
  };
}

/**
 * 画画接龙 screens of the host (seat 0), four seats: the opening prompt (`prompt`), marked done
 * (`prompt-ready`), every seat done with the settle countdown running beside the key
 * (`prompt-countdown`), the drawing step (`draw`), the guess step (`guess`), a guess step whose
 * drawing was missed (`guess-missed`), the hand-over (`transition`, and `transition-last` before
 * the gallery), the third entry of the first chain revealed (`gallery`), and the ended round
 * (`ended`). The task steps are untimed; short countdowns are captured 3 seconds from their end.
 */
export function pictionaryScreenFixture(
  screen:
    | 'prompt'
    | 'prompt-ready'
    | 'prompt-countdown'
    | 'draw'
    | 'guess'
    | 'guess-missed'
    | 'transition'
    | 'transition-last'
    | 'gallery'
    | 'ended',
): RoomFixture {
  switch (screen) {
    case 'prompt':
      return relayFixture(
        playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } }),
        PICTIONARY_IDENTITY,
        CAPTURE_REMAINING_MS,
      );
    case 'prompt-ready':
      return relayFixture(
        drivePictionaryTestCommand(
          playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } }),
          { type: 'pictionary.task.ready.set', isReady: true },
          0,
          READY_MARKED_AT_MS,
        ),
        PICTIONARY_IDENTITY,
        CAPTURE_REMAINING_MS,
      );
    case 'prompt-countdown': {
      // Every seat done, the host's mark last: it arms the shared settle countdown.
      let state = playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } });
      for (const seat of [1, 2, 3, 0])
        state = drivePictionaryTestCommand(
          state,
          { type: 'pictionary.task.ready.set', isReady: true },
          seat,
          READY_MARKED_AT_MS,
        );
      if (state.deadlineAt === null)
        throw new Error('[FAIL-FAST] Pictionary settle countdown is not armed');
      return relayFixture(state, PICTIONARY_IDENTITY, CAPTURE_SHORT_REMAINING_MS);
    }
    case 'draw':
      return relayFixture(
        playPictionaryTestRound({ stopAt: { stepIndex: 1, phase: 'answering' } }),
        PICTIONARY_IDENTITY,
        CAPTURE_REMAINING_MS,
      );
    case 'guess':
      return pictionaryGuessStepFixture();
    case 'guess-missed':
      return relayFixture(
        playPictionaryTestRound({
          missedSeats: [[], [0, 1, 2, 3]],
          stopAt: { stepIndex: 2, phase: 'answering' },
        }),
        PICTIONARY_IDENTITY,
        CAPTURE_REMAINING_MS,
      );
    case 'transition':
      return relayFixture(
        playPictionaryTestRound({ stopAt: { stepIndex: 1, phase: 'transition' } }),
        PICTIONARY_IDENTITY,
        CAPTURE_SHORT_REMAINING_MS,
      );
    case 'transition-last':
      return relayFixture(
        playPictionaryTestRound({
          stopAt: { stepIndex: RELAY_TEST_LAST_STEP, phase: 'transition' },
        }),
        PICTIONARY_IDENTITY,
        CAPTURE_SHORT_REMAINING_MS,
      );
    case 'gallery': {
      // The host advances twice the moment the gallery opens: the third entry's reveal starts
      // then, and has played out 3 seconds before its stay ends.
      let state = playPictionaryTestRound({
        stopAt: { stepIndex: RELAY_TEST_LAST_STEP, phase: 'gallery' },
      });
      const openedAt = state.gallery?.revealStartedAt;
      if (openedAt == null) throw new Error('[FAIL-FAST] Pictionary gallery has no reveal start');
      for (let advance = 0; advance < 2; advance += 1) {
        state = drivePictionaryTestCommand(
          state,
          { type: 'pictionary.gallery.advance' },
          null,
          openedAt,
        );
      }
      return relayFixture(state, PICTIONARY_IDENTITY, CAPTURE_SHORT_REMAINING_MS);
    }
    case 'ended':
      return relayFixture(playPictionaryTestRound(), PICTIONARY_IDENTITY, 0);
  }
}

/**
 * 故事接龙 screens of the host (seat 0), four seats: the opening (`write-open`) and last
 * (`write-ending`) passage, marked done on the second (`write-ready`), every seat done there with
 * the settle countdown running beside the key (`write-countdown`), collecting with the host's
 * passage in (`settling`), the hand-over (`transition`, `transition-last`), the first story's
 * reveal (`gallery`), and the ended round (`ended`). Writing is untimed.
 */
export function storyRelayScreenFixture(
  screen:
    | 'write-open'
    | 'write-ending'
    | 'write-ready'
    | 'write-countdown'
    | 'settling'
    | 'transition'
    | 'transition-last'
    | 'gallery'
    | 'ended',
): RoomFixture {
  switch (screen) {
    case 'write-open':
      return relayFixture(
        playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } }),
        STORY_RELAY_IDENTITY,
        CAPTURE_REMAINING_MS,
      );
    case 'write-ending':
      return relayFixture(
        playStoryRelayTestRound({
          stopAt: { stepIndex: RELAY_TEST_LAST_STEP, phase: 'answering' },
        }),
        STORY_RELAY_IDENTITY,
        CAPTURE_REMAINING_MS,
      );
    case 'write-ready':
      return relayFixture(
        driveStoryRelayTestSeatCommand(
          playStoryRelayTestRound({ stopAt: { stepIndex: 1, phase: 'answering' } }),
          0,
          { type: 'storyrelay.task.ready.set', isReady: true },
          READY_MARKED_AT_MS,
        ),
        STORY_RELAY_IDENTITY,
        CAPTURE_REMAINING_MS,
      );
    case 'write-countdown': {
      // Every seat done, the host's mark last: it arms the shared settle countdown.
      let state = playStoryRelayTestRound({ stopAt: { stepIndex: 1, phase: 'answering' } });
      for (const seat of [1, 2, 3, 0])
        state = driveStoryRelayTestSeatCommand(
          state,
          seat,
          { type: 'storyrelay.task.ready.set', isReady: true },
          READY_MARKED_AT_MS,
        );
      if (state.deadlineAt === null)
        throw new Error('[FAIL-FAST] Story Relay settle countdown is not armed');
      return relayFixture(state, STORY_RELAY_IDENTITY, CAPTURE_SHORT_REMAINING_MS);
    }
    case 'settling': {
      // Collecting runs untimed: the host hands in its passage when step 2 opened, which is when
      // step 1's hand-over ended.
      const openedAt = playStoryRelayTestRound({
        stopAt: { stepIndex: 0, phase: 'transition' },
      }).deadlineAt;
      if (openedAt === null) throw new Error('[FAIL-FAST] Story Relay hand-over has no deadline');
      const state = playStoryRelayTestRound({ stopAt: { stepIndex: 1, phase: 'settling' } });
      return relayFixture(
        driveStoryRelayTestSeatCommand(
          state,
          0,
          { type: 'storyrelay.text.submit', text: storyRelayTestText(1, 0) },
          openedAt,
        ),
        STORY_RELAY_IDENTITY,
        0,
      );
    }
    case 'transition':
      return relayFixture(
        playStoryRelayTestRound({ stopAt: { stepIndex: 1, phase: 'transition' } }),
        STORY_RELAY_IDENTITY,
        CAPTURE_SHORT_REMAINING_MS,
      );
    case 'transition-last':
      return relayFixture(
        playStoryRelayTestRound({
          stopAt: { stepIndex: RELAY_TEST_LAST_STEP, phase: 'transition' },
        }),
        STORY_RELAY_IDENTITY,
        CAPTURE_SHORT_REMAINING_MS,
      );
    case 'gallery':
      return relayFixture(
        playStoryRelayTestRound({ stopAt: { stepIndex: RELAY_TEST_LAST_STEP, phase: 'gallery' } }),
        STORY_RELAY_IDENTITY,
        CAPTURE_SHORT_REMAINING_MS,
      );
    case 'ended':
      return relayFixture(playStoryRelayTestRound(), STORY_RELAY_IDENTITY, 0);
  }
}

/** Board suggestions of `werewolfNominationFixture`: submitter, display name, preset, upvoters. */
const WEREWOLF_NOMINATIONS = [
  { userId: 'u1', displayName: '小雨', preset: '狼王守卫', upvoters: ['u2', 'u3'] },
  { userId: 'u2', displayName: '大熊', preset: '预女猎白', upvoters: [] },
] as const;

/**
 * Werewolf 预女猎白, twelve seats before the deal, with two board suggestions (the more upvoted
 * first, so the list opens on it); seen by the host.
 */
export function werewolfNominationFixture(): RoomFixture {
  const game = createEngineDriver(werewolfEngine, {
    config: { templateRoles: [...werewolfPresetRoles('预女猎白')], rules: {} },
    create: {
      roomCode: WEREWOLF_IDENTITY.roomCode,
      hostUserId: WEREWOLF_IDENTITY.hostUserId,
      nowMs: 0,
    },
    rejectDomainRejections: true,
  });
  for (const nomination of WEREWOLF_NOMINATIONS) {
    game.send(
      {
        type: 'werewolf.board.nominate',
        displayName: nomination.displayName,
        roles: werewolfPresetRoles(nomination.preset),
      },
      nomination.userId,
    );
  }
  for (const nomination of WEREWOLF_NOMINATIONS) {
    for (const voter of nomination.upvoters) {
      game.send({ type: 'werewolf.board.upvote', targetUserId: nomination.userId }, voter);
    }
  }
  return { state: game.state, identity: WEREWOLF_IDENTITY, countdownCaptureAtMs: null };
}

/** The room code and host user id `toolboxIdentityActiveFixture` builds with. */
const TOOLBOX_IDENTITY: FixtureIdentity = { roomCode: '1234', hostUserId: 'host' };

/** The party tool's identity setup in `toolboxIdentityActiveFixture`: three cards for three. */
const TOOLBOX_IDENTITY_CONFIG: ToolboxConfig = {
  tools: ['identity'],
  identity: {
    identities: [
      { name: '狼人', description: '夜里睁眼', count: 1 },
      { name: '村民', description: '', count: 2 },
    ],
    cardsPerPlayer: 1,
  },
};

/**
 * The party tool with its identities dealt to the host, 小雨 and 大熊 (a fixed seed, so a fixed
 * deal): the host's 结束身份 stands in the menu (the host's view).
 */
export function toolboxIdentityActiveFixture(): RoomFixture {
  const game = createEngineDriver(toolboxEngine, {
    config: { config: TOOLBOX_IDENTITY_CONFIG, hostProfile: { displayName: '房主' } },
    create: {
      roomCode: TOOLBOX_IDENTITY.roomCode,
      hostUserId: TOOLBOX_IDENTITY.hostUserId,
      nowMs: 0,
    },
    rejectDomainRejections: true,
  });
  game.send({ type: 'toolbox.member.join', profile: { displayName: '小雨' } }, 'u1');
  game.send({ type: 'toolbox.member.join', profile: { displayName: '大熊' } }, 'u2');
  game.send(
    { type: 'toolbox.session.begin', configVersion: game.state.configVersion },
    TOOLBOX_IDENTITY.hostUserId,
  );
  const state = game.state;
  if (state.phase.kind !== 'active') {
    throw new Error(`[FAIL-FAST] Toolbox fixture is ${state.phase.kind}, not dealt`);
  }
  // The party tool's room sends each viewer a projection (the worker module's
  // projectStateForUser): serve the host's view, as the room would.
  return {
    state: projectToolboxStateForUser(state, TOOLBOX_IDENTITY.hostUserId),
    identity: TOOLBOX_IDENTITY,
    countdownCaptureAtMs: null,
  };
}

/** Replace every string (value or key) equal to a fixture id by the real room's id. */
function rebind(value: unknown, ids: ReadonlyMap<string, string>): unknown {
  if (typeof value === 'string') return ids.get(value) ?? value;
  if (Array.isArray(value)) return value.map((item) => rebind(item, ids));
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [ids.get(key) ?? key, rebind(item, ids)]),
    );
  }
  return value;
}

/** The identity part of the server's snapshot answer to a SYNC (the state is not read here). */
const serverSnapshotFrameSchema = z.object({
  type: z.literal('SYNC_RESULT'),
  outcome: z.literal('snapshot'),
  snapshot: z.object({
    revision: z.int().nonnegative(),
    state: z.object({ roomCode: z.string(), hostUserId: z.string() }),
  }),
});

/**
 * The seats of a seat-map game's snapshot (each game owns its roster shape, so this is read only
 * for a player-view fixture): a seat is empty, a bot (no user identity) or a person.
 */
const serverSeatMapFrameSchema = z.object({
  snapshot: z.object({
    state: z.object({
      roster: z.record(
        z.string(),
        z.union([z.null(), z.object({ kind: z.literal('bot') }), z.object({ userId: z.string() })]),
      ),
    }),
  }),
});

/** The people seated in a seat-map game's snapshot answer (`readServerSnapshot` matched it). */
function readSeatedUserIds(frame: unknown): readonly string[] {
  const { snapshot } = serverSeatMapFrameSchema.parse(frame);
  return Object.values(snapshot.state.roster).flatMap((occupant) =>
    occupant !== null && 'userId' in occupant ? [occupant.userId] : [],
  );
}

/**
 * Reads the server's snapshot answer to the forwarded SYNC: the real room code, host and
 * revision. Any other frame (a push before it) is skipped; a snapshot of another shape throws.
 */
function readServerSnapshot(message: string | Buffer): {
  readonly roomCode: string;
  readonly hostUserId: string;
  readonly revision: number;
  /** The parsed frame, for a game-specific read of the same snapshot. */
  readonly frame: unknown;
} | null {
  if (typeof message !== 'string') throw new Error('[FAIL-FAST] Binary room frame');
  const frame: unknown = JSON.parse(message);
  const isSnapshot = z
    .object({ type: z.literal('SYNC_RESULT'), outcome: z.literal('snapshot') })
    .safeParse(frame).success;
  if (!isSnapshot) return null;
  const { snapshot } = serverSnapshotFrameSchema.parse(frame);
  return {
    roomCode: snapshot.state.roomCode,
    hostUserId: snapshot.state.hostUserId,
    revision: snapshot.revision,
    frame,
  };
}

/**
 * Answer the page's room socket with `fixture` instead of the server's room state. Install before
 * the page enters the room (Playwright routes only sockets opened after the route exists).
 *
 * The first SYNC goes to the real server; its snapshot supplies the real room code and host user
 * id, which replace the fixture's ids, and the fixture is sent as that SYNC's snapshot. From then
 * on the page talks to the fixture alone: every SYNC gets the same snapshot and every COMMAND is
 * answered `unavailable`, or rejected with the fixture's `commandRejection` when it has one (the
 * screen is a still picture; nothing it sends may change it).
 */
export async function serveRoomFixture(page: Page, fixture: RoomFixture): Promise<void> {
  await page.routeWebSocket('**/ws*', (ws: WebSocketRoute) => {
    const server = ws.connectToServer();
    let snapshot: RoomSnapshot<BaseGameState<string>> | null = null;
    let firstRequestId: string | null = null;
    const sendSnapshot = (requestId: string) => {
      if (snapshot === null) throw new Error('[FAIL-FAST] Fixture snapshot not built yet');
      ws.send(JSON.stringify(createSyncSnapshotFrame(requestId, snapshot)));
    };
    server.onMessage((message) => {
      if (snapshot !== null) return;
      const real = readServerSnapshot(message);
      if (real === null || firstRequestId === null) return;
      const ids = new Map([
        [fixture.identity.roomCode, real.roomCode],
        [fixture.identity.hostUserId, real.hostUserId],
      ]);
      const { viewerUserId } = fixture.identity;
      if (viewerUserId !== undefined) {
        const players = readSeatedUserIds(real.frame).filter(
          (userId) => userId !== real.hostUserId,
        );
        const [player, ...others] = players;
        if (player === undefined || others.length > 0) {
          throw new Error(
            `[FAIL-FAST] A player-view fixture needs exactly one seated non-host, got ${players.length}`,
          );
        }
        ids.set(viewerUserId, player);
      }
      const state = rebind(fixture.state, ids) as BaseGameState<string>;
      snapshot = createRoomSnapshot(state, real.revision + 1);
      sendSnapshot(firstRequestId);
    });
    ws.onMessage((message) => {
      // Keepalive stays with the page: the real socket carries only the first SYNC.
      if (message === 'ping') {
        ws.send('pong');
        return;
      }
      if (typeof message !== 'string') throw new Error('[FAIL-FAST] Binary room frame');
      const frame = parseClientFrame(JSON.parse(message));
      if (frame.type === 'COMMAND') {
        const { commandId } = frame;
        const reason = fixture.commandRejection;
        ws.send(
          JSON.stringify(
            reason === undefined
              ? createCommandUnavailableFrame(commandId)
              : createCommandDecidedFrame(commandId, { kind: 'rejected', commandId, reason }),
          ),
        );
        return;
      }
      if (snapshot !== null) {
        sendSnapshot(frame.requestId);
        return;
      }
      // Ask the real room for its snapshot whatever revision the page already holds (the
      // server answers `current` for a known revision, which carries no identity).
      firstRequestId = frame.requestId;
      server.send(JSON.stringify(createSyncFrame(frame.requestId, null)));
    });
  });
}

/** Six players at the 画里有话 table (the default six-seat room), every seat a person. */
const DRAWBLUFF_NAMES = ['小雨', '米粒', '大熊', '阿哲', '豆豆', '七七'];

/** Twelve characters: a long name that still fits the vote screen's caption. */
const DRAWBLUFF_LONG_NAME = '一二三四五六七八九十甲乙';

/** Thirty characters, the nickname limit: the reveal's person tags cut it with an ellipsis. */
const DRAWBLUFF_MAX_NAME = '春眠不觉晓处处闻啼鸟夜来风雨声花落知多少白日依山尽黄河入海流';

/** A second thirty-character name, so the artist and a fake's author both run to the limit. */
const DRAWBLUFF_MAX_NAME_B = '床前明月光疑是地上霜举头望明月低头思故乡锄禾日当午汗滴禾下土';

/** 32 UTF-16 units, the answer limit: a vote choice this long takes the whole row. */
const drawbluffLongAnswer = (seat: number) => `${seat}号的答案`.padEnd(32, '长');

/** 32 UTF-16 units, the prompt limit: the reveal's answer at its longest. */
const drawbluffLongPrompt = ({ round, seat }: { round: number; seat: number }) =>
  `第${round}轮${seat}号的题目`.padEnd(32, '长');

/** Fifteen seats, the table's maximum: three people, the rest bots the host may take over. */
const DRAWBLUFF_FIFTEEN = { names: ['小雨', '米粒', '大熊'], numberOfPlayers: 15 } as const;

export type DrawbluffScreen =
  | 'lobby'
  | 'dealing'
  | 'deal-failed'
  | 'word-select'
  | 'word-select-spectator'
  | 'word-chosen'
  | 'drawing'
  | 'drawn'
  | 'drawing-countdown'
  | 'answer'
  | 'answer-duplicate'
  | 'answer-submitted'
  | 'answer-countdown'
  | 'answer-artist'
  | 'answer-spectator'
  | 'vote'
  | 'vote-cast'
  | 'vote-countdown'
  | 'vote-overdue'
  | 'vote-long'
  | 'vote-15'
  | 'vote-artist'
  | 'vote-spectator'
  | 'reveal-host'
  | 'reveal-player'
  | 'reveal-15'
  | 'reveal-long'
  | 'ended';

/**
 * 画里有话 screens, built through the real engine and projected for the viewer. The viewer is the
 * page's user: the host (seat 1, a guesser of the first picture, unless the screen says otherwise;
 * seat 0 for the artist's view; no seat for a spectator), or, for `reveal-player` and `reveal-15`,
 * the non-host at seat 1 (`u1`): another page creates the real room and the page user takes seat 1
 * (`RoomFixture.identity.viewerUserId`). The first picture is seat 0's.
 * Reveals where someone was fooled: seat 2 falls for seat 3's fake, everyone else finds the truth
 * (`reveal-15` spreads its votes as the stress sample does). Where the samples draw a sent reaction
 * (answer submitted, voting, the host's reveal, `reveal-15`), the viewer has sent the artist a flower.
 * Drawing and answering are untimed: 完成编辑 marks the viewer done (`drawn`, `answer-submitted`),
 * and the last mark arms the shared settle countdown beside the key (`drawing-countdown`,
 * `answer-countdown`), as the last vote does (`vote-countdown`); each is captured while it runs,
 * `vote-overdue` long after it (the host's rescue).
 */
export function drawbluffScreenFixture(screen: DrawbluffScreen): RoomFixture {
  const sixAt = (hostSeat: number | null) =>
    buildDrawbluffTestLobby({ names: DRAWBLUFF_NAMES, numberOfPlayers: 6, hostSeat });
  const play = (
    lobby: DrawbluffState,
    target: Parameters<typeof playDrawbluffTestGameToStage>[1],
    options?: Parameters<typeof playDrawbluffTestGameToStage>[2],
  ) => playDrawbluffTestGameToStage(startDrawbluffTestGame(lobby), target, options);
  const foolSeat2: NonNullable<
    Parameters<typeof playDrawbluffTestGameToStage>[2]
  >['chooseVote'] = ({ seat, choices }) => {
    const pick = choices.find((choice) =>
      seat === 2 ? choice.authorSeat === 3 : choice.authorSeat === null,
    );
    if (pick === undefined) throw new Error('[FAIL-FAST] Drawbluff fixture has no choice to pick');
    return pick.id;
  };
  /** On seat `a`'s picture, every seat before `a - 1` falls for seat `a - 1`'s fake. */
  const foolBySeatBeforeArtist: typeof foolSeat2 = ({ seat, artistSeat, choices }) => {
    const author = seat < artistSeat - 1 ? artistSeat - 1 : null;
    const pick = choices.find((choice) => choice.authorSeat === author);
    if (pick === undefined) throw new Error('[FAIL-FAST] Drawbluff fixture has no choice to pick');
    return pick.id;
  };
  const asHost = (state: DrawbluffState): RoomFixture => ({
    state: projectDrawbluffStateForUser(state, 'host'),
    identity: { roomCode: '1234', hostUserId: 'host' },
    countdownCaptureAtMs: null,
  });
  /** Seat 1's view (`u1`, not the host): the page user joins the real room at seat 1. */
  const asSeat1 = (state: DrawbluffState): RoomFixture => ({
    state: projectDrawbluffStateForUser(state, 'u1'),
    identity: { roomCode: '1234', hostUserId: 'host', viewerUserId: 'u1' },
    countdownCaptureAtMs: null,
  });
  const fields = (state: DrawbluffState) => {
    if (state.match === null) throw new Error('[FAIL-FAST] Drawbluff fixture has no match');
    return { gameSequence: state.gameSequence, round: state.match.round };
  };
  /** The user at `seat` of a `sixAt(1)` lobby: the host at seat 1, else `u<seat>`. */
  const userAt = (seat: number) => (seat === 1 ? 'host' : `u${seat}`);
  /** Seat `seat` presses 完成编辑 on its drawing. */
  const markDrawn = (state: DrawbluffState, seat: number): DrawbluffState =>
    driveDrawbluffTestCommand(
      state,
      { type: 'drawbluff.drawing.ready.set', ...fields(state), isReady: true },
      userAt(seat),
      null,
      READY_MARKED_AT_MS,
    );
  /** Seat `seat` presses 完成编辑 on its fake answer for the first picture. */
  const markAnswered = (state: DrawbluffState, seat: number, text: string): DrawbluffState =>
    driveDrawbluffTestCommand(
      state,
      {
        type: 'drawbluff.answer.ready.set',
        ...fields(state),
        pictureIndex: 0,
        isReady: true,
        text,
      },
      userAt(seat),
      null,
      READY_MARKED_AT_MS,
    );
  /** The armed settle countdown, captured 3 seconds before its end. */
  const capturedCountdown = (state: DrawbluffState): RoomFixture => {
    const deadlineAt = state.match?.deadlineAt;
    if (deadlineAt == null) throw new Error('[FAIL-FAST] Drawbluff fixture countdown is not armed');
    return { ...asHost(state), countdownCaptureAtMs: deadlineAt - CAPTURE_SHORT_REMAINING_MS };
  };
  /** The viewer (`userId`) sends the first picture's artist a flower, the sent state the samples draw. */
  const sendFlower = (state: DrawbluffState, userId: string) =>
    driveDrawbluffTestCommand(
      state,
      { type: 'drawbluff.reaction.submit', ...fields(state), pictureIndex: 0, reaction: 'flower' },
      userId,
    );
  /** Seat `seat` (the host at seat 1, else `u<seat>`) votes on the first picture for `author`'s answer. */
  const voteFor = (
    state: DrawbluffState,
    seat: number,
    author: number | null,
    nowMs: number,
  ): DrawbluffState => {
    const pick = state.match?.choices.find((choice) => choice.authorSeat === author);
    if (pick === undefined) throw new Error('[FAIL-FAST] Drawbluff fixture has no choice to pick');
    return driveDrawbluffTestCommand(
      state,
      { type: 'drawbluff.vote.submit', ...fields(state), pictureIndex: 0, optionId: pick.id },
      seat === 1 ? 'host' : `u${seat}`,
      null,
      nowMs,
    );
  };
  /**
   * Fifteen seats, seat 0's picture: six find the truth and eight are fooled across four fakes
   * (3 · 3 · 1 · 1), the spread the stress sample draws, so the score board stays on the first screen.
   */
  const FIFTEEN_FOOLED_BY: Readonly<Record<number, number>> = {
    2: 6,
    3: 6,
    5: 6,
    8: 9,
    11: 9,
    13: 9,
    9: 8,
    14: 4,
  };
  const foolFifteen: typeof foolSeat2 = ({ seat, choices }) => {
    const author = FIFTEEN_FOOLED_BY[seat] ?? null;
    const pick = choices.find((choice) => choice.authorSeat === author);
    if (pick === undefined) throw new Error('[FAIL-FAST] Drawbluff fixture has no choice to pick');
    return pick.id;
  };

  switch (screen) {
    case 'lobby':
      return asHost(sixAt(0));
    case 'dealing':
      return asHost(startDrawbluffTestGame(sixAt(1)));
    case 'deal-failed': {
      const started = startDrawbluffTestGame(sixAt(1));
      return asHost(
        driveDrawbluffSystemCommand(started, {
          type: 'drawbluff.words.failed',
          ...fields(started),
          reason: 'inventory',
        }),
      );
    }
    case 'word-select':
      return asHost(play(sixAt(1), 'wordSelect'));
    case 'word-select-spectator':
      return asHost(play(sixAt(null), 'wordSelect'));
    case 'word-chosen': {
      const dealt = play(sixAt(1), 'wordSelect');
      return asHost(
        driveDrawbluffTestCommand(dealt, {
          type: 'drawbluff.word.choose',
          ...fields(dealt),
          word: '第1轮题目1',
        }),
      );
    }
    case 'drawing':
      return asHost(play(sixAt(1), 'drawing'));
    case 'drawn':
      // The viewer (seat 1) is done; the others are still drawing.
      return asHost(markDrawn(play(sixAt(1), 'drawing'), 1));
    case 'drawing-countdown': {
      // Every artist done, the viewer's mark last: it arms the shared settle countdown.
      let drawing = play(sixAt(1), 'drawing');
      for (const seat of [0, 2, 3, 4, 5, 1]) drawing = markDrawn(drawing, seat);
      return capturedCountdown(drawing);
    }
    case 'answer':
      return asHost(play(sixAt(1), 'writing'));
    case 'answer-duplicate':
      return {
        ...asHost(play(sixAt(1), 'writing')),
        commandRejection: DRAWBLUFF_REASONS.answerDuplicate,
      };
    case 'answer-submitted':
      // The viewer (seat 1) is done; the other guessers are still writing.
      return asHost(
        sendFlower(markAnswered(play(sixAt(1), 'writing'), 1, '一只在跳绳的猫'), 'host'),
      );
    case 'answer-countdown': {
      // Every guesser of seat 0's picture done, the viewer's mark last: the countdown runs.
      let writing = sendFlower(play(sixAt(1), 'writing'), 'host');
      for (const seat of [2, 3, 4, 5]) writing = markAnswered(writing, seat, `假答案${seat}`);
      return capturedCountdown(markAnswered(writing, 1, '一只在跳绳的猫'));
    }
    case 'answer-artist':
      return asHost(play(sixAt(0), 'writing'));
    case 'answer-spectator':
      return asHost(play(sixAt(null), 'writing'));
    case 'vote':
      return asHost(sendFlower(play(sixAt(1), 'voting'), 'host'));
    case 'vote-cast': {
      // The viewer (seat 1) has voted for seat 3's fake; the others have not voted yet.
      const voting = sendFlower(play(sixAt(1), 'voting'), 'host');
      return asHost(voteFor(voting, 1, 3, VOTES_CAST_AT_MS));
    }
    case 'vote-countdown':
    case 'vote-overdue': {
      // Everyone has voted (seat 1 for seat 3's fake, the rest for the truth): the countdown runs.
      let voting = sendFlower(play(sixAt(1), 'voting'), 'host');
      for (let seat = 1; seat < 6; seat += 1)
        voting = voteFor(voting, seat, seat === 1 ? 3 : null, VOTES_CAST_AT_MS);
      const deadlineAt = voting.match?.deadlineAt;
      if (deadlineAt == null)
        throw new Error('[FAIL-FAST] Drawbluff fixture countdown is not armed');
      return {
        ...asHost(voting),
        // While it runs, or (null) on the page's own clock, long after it: the settle is overdue.
        countdownCaptureAtMs:
          screen === 'vote-countdown' ? deadlineAt - CAPTURE_SHORT_REMAINING_MS : null,
      };
    }
    case 'vote-long':
      return asHost(
        play(
          buildDrawbluffTestLobby({
            names: DRAWBLUFF_NAMES.map((name, seat) => (seat === 0 ? DRAWBLUFF_LONG_NAME : name)),
            numberOfPlayers: 6,
            hostSeat: 1,
          }),
          'voting',
          { writeAnswer: ({ seat }) => (seat === 2 ? drawbluffLongAnswer(seat) : `假答案${seat}`) },
        ),
      );
    case 'vote-15':
      return asHost(play(buildDrawbluffTestLobby({ ...DRAWBLUFF_FIFTEEN, hostSeat: 1 }), 'voting'));
    case 'vote-artist':
      return asHost(play(sixAt(0), 'voting'));
    case 'vote-spectator':
      return asHost(play(sixAt(null), 'voting'));
    case 'reveal-host':
      return asHost(sendFlower(play(sixAt(1), 'reveal', { chooseVote: foolSeat2 }), 'host'));
    case 'reveal-player':
      // The host sits at seat 0; seat 1 (u1) is the viewer and has not reacted yet.
      return asSeat1(play(sixAt(0), 'reveal', { chooseVote: foolSeat2 }));
    case 'reveal-15':
      return asSeat1(
        sendFlower(
          play(buildDrawbluffTestLobby({ ...DRAWBLUFF_FIFTEEN, hostSeat: 0 }), 'reveal', {
            chooseVote: foolFifteen,
          }),
          'u1',
        ),
      );
    case 'reveal-long':
      // Every text at its limit: the prompt, each fake, and the artist's and the fooling author's
      // names; seat 3's fake fools seat 2, so three long fakes go unpicked; the host has reacted.
      return asHost(
        sendFlower(
          play(
            buildDrawbluffTestLobby({
              names: DRAWBLUFF_NAMES.map((name, seat) =>
                seat === 0 ? DRAWBLUFF_MAX_NAME : seat === 3 ? DRAWBLUFF_MAX_NAME_B : name,
              ),
              numberOfPlayers: 6,
              hostSeat: 1,
            }),
            'reveal',
            {
              chooseVote: foolSeat2,
              writeAnswer: ({ seat }) => drawbluffLongAnswer(seat),
              promptFor: drawbluffLongPrompt,
            },
          ),
          'host',
        ),
      );
    case 'ended':
      // Distinct totals so the board crowns one champion (6000…11500, no tie).
      return asHost(play(sixAt(1), 'ended', { chooseVote: foolBySeatBeforeArtist }));
  }
}
