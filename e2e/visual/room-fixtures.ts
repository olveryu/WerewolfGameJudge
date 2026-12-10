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
  projectDecryptoStateForUser,
} from '../../packages/game-engine/src/games/decrypto/public';
import {
  DEFAULT_DRAWGUESS_CONFIG,
  type DrawGuessCommand,
  drawGuessEngine,
} from '../../packages/game-engine/src/games/drawguess/public';
import type { SecrethitlerState } from '../../packages/game-engine/src/games/secrethitler/public';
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
import type {
  CommandContext,
  CommandExecutionContext,
  GameCommand,
  GameEffect,
  GameEngineDefinition,
  GameEvent,
} from '../../packages/game-engine/src/platform/engine';
import type { BaseGameState } from '../../packages/game-engine/src/platform/protocol/roomSnapshot';
import {
  createRoomSnapshot,
  type RoomSnapshot,
} from '../../packages/game-engine/src/platform/protocol/roomSnapshot';
import { createSeededRng } from '../../packages/game-engine/src/platform/random';
import {
  createCommandUnavailableFrame,
  createSyncFrame,
  createSyncSnapshotFrame,
  parseClientFrame,
} from '../../packages/game-engine/src/platform/realtime/protocol';
import type { RosterMap } from '../../packages/game-engine/src/platform/room/seating/roster';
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
  buildDecryptoTestLobby,
  driveDecryptoTestCommand,
} from '../../packages/web/src/test-utils/decryptoState';
import { playFibkingTestRound } from '../../packages/web/src/test-utils/fibkingState';
import {
  buildSecrethitlerPhaseStates,
  playSecrethitlerToPolicyPeek,
} from '../../packages/web/src/test-utils/secrethitlerState';
import { playStoryRelayTestRound } from '../../packages/web/src/test-utils/storyrelayState';
import { playUndercoverTestRound } from '../../packages/web/src/test-utils/undercoverState';

/** The room identity a fixture was built for, rebound to the real room on the page. */
interface FixtureIdentity {
  readonly roomCode: string;
  readonly hostUserId: string;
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
}

/**
 * Plays commands through a game engine the way the room does (decide, then evolve and normalize),
 * for the fixtures that build their state command by command. Each command gets the next
 * command number as its id and random seed; `clock` gives its `nowMs`. A rejected or
 * domain-rejected command throws, naming the game and the command.
 */
function createFixtureDriver<
  TState extends BaseGameState<string>,
  TCommand extends GameCommand,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
>(
  engine: Pick<
    GameEngineDefinition<string, TState, unknown, TCommand, TEvent, TEffect>,
    'gameType' | 'decide' | 'evolve' | 'normalize'
  >,
  initialState: TState,
  clock: (commandNumber: number) => number,
) {
  let state = initialState;
  let commandNumber = 0;
  const run = (command: TCommand, actorContext: DriverActorContext): void => {
    commandNumber += 1;
    const decision = engine.decide(state, command, {
      ...actorContext,
      nowMs: clock(commandNumber),
      commandId: `command:${commandNumber}`,
      randomSeed: `seed:${commandNumber}`,
    });
    if (decision.kind === 'reject') {
      throw new Error(
        `[FAIL-FAST] ${engine.gameType} fixture: ${command.type} rejected: ${decision.reason}`,
      );
    }
    if (decision.outcome.kind === 'domainRejected') {
      throw new Error(
        `[FAIL-FAST] ${engine.gameType} fixture: ${command.type} domain rejected: ${decision.outcome.reason}`,
      );
    }
    state = engine.normalize(
      decision.events.reduce((current, event) => engine.evolve(current, event), state),
    );
  };
  return {
    /** The state after the last command (a function: a command changes it under narrowing). */
    state: (): TState => state,
    asUser: (command: TCommand, userId: string, controlledSeat: number | null = null): void =>
      run(command, { actor: { kind: 'user', userId }, controlledSeat }),
    asSystem: (command: TCommand, effectId: string): void =>
      run(command, { actor: { kind: 'system', effectId }, controlledSeat: null }),
  };
}

/** The actor half of a `CommandContext` (each variant without its execution fields). */
type DriverActorContext = CommandContext extends infer TContext
  ? TContext extends CommandContext
    ? Omit<TContext, keyof CommandExecutionContext>
    : never
  : never;

/** Time left on a running countdown at the capture. */
const CAPTURE_REMAINING_MS = 25_000;

/** The room code and host user id `playAvalonTestGame` uses (see its source). */
const AVALON_IDENTITY: FixtureIdentity = { roomCode: 'ABCD', hostUserId: 'host-1' };

/** The seat `playAvalonTestGame` gives the host (`avalonTestSeatUser(0)`). */
const AVALON_HOST_SEAT = 0;

/** The room code and host user id `createEngineGame` uses (see its source). */
const WEREWOLF_IDENTITY: FixtureIdentity = { roomCode: '1234', hostUserId: 'host-uid' };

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
    game.dispatchAsSeatOrThrow(0, { type: 'werewolf.role.viewed' }, 'host views the avenger');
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
const DRAWGUESS_WORDS = [
  { word: '大熊猫', pinyinInitials: 'd x m' },
  { word: '火锅', pinyinInitials: 'h g' },
  { word: '风筝', pinyinInitials: 'f z' },
] as const;

/**
 * DrawGuess, four seats (the host, 小雨 and two bots): the first turn someone other than the
 * host draws, parked in its drawing phase, so the host is answering.
 */
export function drawGuessAnsweringFixture(): RoomFixture {
  // A fixed instant in the app's own era, since the page clock is set to the fixture's time.
  let nowMs = Date.UTC(2026, 0, 1);
  const game = createFixtureDriver(
    drawGuessEngine,
    drawGuessEngine.createInitialState(
      { ...DEFAULT_DRAWGUESS_CONFIG, numberOfPlayers: 4 },
      { roomCode: 'ABCD', hostUserId: DRAWGUESS_HOST, nowMs, commandId: 'create' },
    ),
    () => nowMs,
  );
  const asSeat = (command: DrawGuessCommand, seat: number) =>
    game.asUser(
      command,
      seat === 1 ? DRAWGUESS_SECOND_PLAYER : DRAWGUESS_HOST,
      seat <= 1 ? null : seat,
    );
  const asSystem = (command: DrawGuessCommand) => game.asSystem(command, 'effect:visual');

  asSeat({ type: 'room.seat.take', seat: 0, profile: { displayName: '阿杰' } }, 0);
  asSeat({ type: 'room.seat.take', seat: 1, profile: { displayName: '小雨' } }, 1);
  asSeat({ type: 'room.seat.fillBots' }, 0);
  asSeat({ type: 'drawguess.game.begin' }, 0);
  for (let turnIndex = 0; game.state().phase.kind === 'wordSelect'; turnIndex += 1) {
    asSystem({
      type: 'drawguess.words.dealt',
      gameSequence: game.state().gameSequence,
      turnIndex,
      choices: [...DRAWGUESS_WORDS],
    });
    const dealt = game.state().phase;
    if (dealt.kind !== 'wordSelect') {
      throw new Error(`[FAIL-FAST] DrawGuess turn ${turnIndex} dealt no words`);
    }
    asSeat(
      {
        type: 'drawguess.word.choose',
        word: DRAWGUESS_WORDS[0].word,
        phaseRevision: game.state().phaseRevision,
        turnIndex,
      },
      dealt.drawerSeat,
    );
    if (dealt.drawerSeat !== 0) {
      const drawing = game.state().phase;
      if (drawing.kind !== 'drawing') {
        throw new Error(`[FAIL-FAST] DrawGuess expected drawing, got ${drawing.kind}`);
      }
      return {
        state: game.state(),
        identity: { roomCode: 'ABCD', hostUserId: DRAWGUESS_HOST },
        countdownCaptureAtMs: drawingCaptureAt(drawing.deadlineAt),
      };
    }
    // The host drew this turn: let it and its round end expire, then deal the next turn.
    for (const kind of ['drawing', 'roundEnd'] as const) {
      const phase = game.state().phase;
      if (phase.kind !== kind || phase.deadlineAt === null) {
        throw new Error(`[FAIL-FAST] DrawGuess expected a timed ${kind}, got ${phase.kind}`);
      }
      nowMs = phase.deadlineAt;
      asSystem({ type: 'drawguess.phase.settleExpired' });
    }
  }
  throw new Error(
    `[FAIL-FAST] DrawGuess reached ${game.state().phase.kind} before a guessing turn`,
  );
}

/** The room code and host user id `buildDecryptoTestLobby` uses (see its source). */
const DECRYPTO_IDENTITY: FixtureIdentity = { roomCode: '1234', hostUserId: 'host' };

/**
 * Decrypto, four seats, round 2 open after a played round 1: every screen of the round carries
 * the folded 参考 of the team's round-1 clues (the host's view).
 */
export function decryptoRoundTwoFixture(): RoomFixture {
  const roundOne = buildDecryptoRoundCompleteTestGame(buildDecryptoTestLobby());
  const state: DecryptoState = driveDecryptoTestCommand(roundOne, {
    type: 'decrypto.reveal.continue',
    gameSequence: roundOne.gameSequence,
  });
  if (state.phase.kind !== 'playing' || state.phase.game.round !== 2) {
    throw new Error('[FAIL-FAST] Decrypto fixture did not open round 2');
  }
  // Decrypto's room sends each viewer a projection (the worker module's projectStateForUser):
  // serve the host's view, as the room would.
  return {
    state: projectDecryptoStateForUser(state, DECRYPTO_IDENTITY.hostUserId),
    identity: DECRYPTO_IDENTITY,
    countdownCaptureAtMs: null,
  };
}

/** The room code and host user id `playStoryRelayTestRound` uses (see its source). */
const STORY_RELAY_IDENTITY: FixtureIdentity = { roomCode: 'ABCD', hostUserId: 'host-1' };

/**
 * Story Relay, four seats, the second relay step open: each seat writes on from the previous
 * passage, shown in its fold above the editor (the host's view).
 */
export function storyRelaySecondStepFixture(): RoomFixture {
  const state = playStoryRelayTestRound({ stopAt: { stepIndex: 1, phase: 'answering' } });
  return {
    state,
    identity: STORY_RELAY_IDENTITY,
    countdownCaptureAtMs:
      state.deadlineAt === null ? null : state.deadlineAt - CAPTURE_REMAINING_MS,
  };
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
  const game = createFixtureDriver(
    werewolfEngine,
    werewolfEngine.createInitialState(
      { templateRoles: [...werewolfPresetRoles('预女猎白')], rules: {} },
      {
        roomCode: WEREWOLF_IDENTITY.roomCode,
        hostUserId: WEREWOLF_IDENTITY.hostUserId,
        nowMs: 0,
        commandId: 'create',
      },
    ),
    (commandNumber) => commandNumber,
  );
  for (const nomination of WEREWOLF_NOMINATIONS) {
    game.asUser(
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
      game.asUser({ type: 'werewolf.board.upvote', targetUserId: nomination.userId }, voter);
    }
  }
  return { state: game.state(), identity: WEREWOLF_IDENTITY, countdownCaptureAtMs: null };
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
  const game = createFixtureDriver(
    toolboxEngine,
    toolboxEngine.createInitialState(
      { config: TOOLBOX_IDENTITY_CONFIG, hostProfile: { displayName: '房主' } },
      {
        roomCode: TOOLBOX_IDENTITY.roomCode,
        hostUserId: TOOLBOX_IDENTITY.hostUserId,
        nowMs: 0,
        commandId: 'create',
      },
    ),
    (commandNumber) => commandNumber,
  );
  game.asUser({ type: 'toolbox.member.join', profile: { displayName: '小雨' } }, 'u1');
  game.asUser({ type: 'toolbox.member.join', profile: { displayName: '大熊' } }, 'u2');
  game.asUser(
    { type: 'toolbox.session.begin', configVersion: game.state().configVersion },
    TOOLBOX_IDENTITY.hostUserId,
  );
  const state = game.state();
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
 * Reads the server's snapshot answer to the forwarded SYNC: the real room code, host and
 * revision. Any other frame (a push before it) is skipped; a snapshot of another shape throws.
 */
function readServerSnapshot(message: string | Buffer): {
  readonly roomCode: string;
  readonly hostUserId: string;
  readonly revision: number;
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
  };
}

/**
 * Answer the page's room socket with `fixture` instead of the server's room state. Install before
 * the page enters the room (Playwright routes only sockets opened after the route exists).
 *
 * The first SYNC goes to the real server; its snapshot supplies the real room code and host user
 * id, which replace the fixture's ids, and the fixture is sent as that SYNC's snapshot. From then
 * on the page talks to the fixture alone: every SYNC gets the same snapshot and every COMMAND is
 * answered `unavailable` (the screen is a still picture; nothing it sends may change it).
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
        ws.send(JSON.stringify(createCommandUnavailableFrame(frame.commandId)));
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
