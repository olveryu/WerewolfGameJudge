/** Canonical Avalon states for client tests (AU-46): minimal, and played through the real engine. */

import { avalonActionId } from '@game-judge/game-engine/games/avalon/public';
import {
  AVALON_LADY_MIN_PLAYERS,
  AVALON_NIGHT_STEPS,
  AVALON_NIGHT_VIEW_ACTION_KEY,
  type AvalonCommand,
  avalonEngine,
  type AvalonNightStep,
  type AvalonPublicCommand,
  type AvalonState,
  type AvalonView,
  DEFAULT_AVALON_CONFIG,
  getAvalonNightParticipants,
  isAvalonEvilRole,
  projectAvalonStateForUser,
} from '@game-judge/game-engine/games/avalon/public';

import type { ReviewTestRounds } from './reviewTestRounds';

const ROOM_CODE = 'ABCD';
const HOST_USER_ID = 'host-1';
const PLAYER_COUNT = 5;

type CommandContext = Parameters<typeof avalonEngine.decide>[2];

/** The engine's initial lobby state for room ABCD, with field overrides. */
export function buildAvalonTestState(overrides: Partial<AvalonState> = {}): AvalonState {
  return {
    ...avalonEngine.createInitialState(DEFAULT_AVALON_CONFIG, {
      roomCode: ROOM_CODE,
      hostUserId: HOST_USER_ID,
      nowMs: 0,
      commandId: 'create',
    }),
    ...overrides,
  };
}

/** The client's view submission for the current night step of `state`. */
export function avalonViewNightCommand(state: AvalonState): AvalonPublicCommand {
  if (state.phase.kind !== 'night' || state.phase.steps.current === null) {
    throw new Error('Expected an active Avalon night step');
  }
  const { stepId, serial } = state.phase.steps.current;
  return {
    type: 'avalon.step.submit',
    gameSequence: state.gameSequence,
    submission: { stepId, serial, actionKey: AVALON_NIGHT_VIEW_ACTION_KEY },
  };
}

/** A night phase positioned at `step` with nobody having viewed yet. */
export function avalonNightPhase(step: AvalonNightStep): AvalonState['phase'] {
  return {
    kind: 'night',
    steps: {
      order: [...AVALON_NIGHT_STEPS],
      current: { stepId: step, serial: AVALON_NIGHT_STEPS.indexOf(step) },
      records: {},
      deadlineMs: null,
    },
  };
}

/** The current night step of `state`, or null outside the night. */
export function avalonCurrentNightStep(state: AvalonState): AvalonNightStep | null {
  return state.phase.kind === 'night' ? (state.phase.steps.current?.stepId ?? null) : null;
}

/** The user at each seat of `playAvalonTestGame`: the host at seat 0, `u<seat>` elsewhere. */
export function avalonTestSeatUser(seat: number): string {
  return seat === 0 ? HOST_USER_ID : `u${seat}`;
}

/**
 * A numeric target plays that many failed quests with five human players,
 * then the requested rejected proposals and optional open vote or quest.
 * Named targets stop at the first matching phase. Lady needs nine players;
 * assassin needs three successful quests.
 */
export function playAvalonTestGame(
  target: 'viewing' | 'night' | 'voteResult' | 'questResult' | 'lady' | 'assassin' | 0 | 1 | 2 | 3,
  rejectedProposals = 0,
  stop: 'nominate' | 'vote' | 'quest' = 'nominate',
): AvalonState {
  let nowMs = 0;
  let commandNumber = 0;
  const numberOfPlayers = target === 'lady' ? AVALON_LADY_MIN_PLAYERS : PLAYER_COUNT;
  let state = avalonEngine.createInitialState(
    { ...DEFAULT_AVALON_CONFIG, numberOfPlayers },
    { roomCode: ROOM_CODE, hostUserId: HOST_USER_ID, nowMs, commandId: 'create' },
  );
  const read = (): AvalonState => state;
  const execution = () => {
    commandNumber += 1;
    return { nowMs, commandId: `command:${commandNumber}`, randomSeed: `seed:${commandNumber}` };
  };
  const apply = (command: AvalonCommand, context: CommandContext) => {
    const decision = avalonEngine.decide(state, command, context);
    if (decision.kind === 'reject') {
      throw new Error(`[FAIL-FAST] ${command.type} rejected: ${decision.reason}`);
    }
    state = decision.events.reduce(avalonEngine.evolve, state);
  };
  const asSeat = (command: AvalonPublicCommand, seat: number) =>
    apply(command, {
      actor: { kind: 'user', userId: avalonTestSeatUser(seat) },
      controlledSeat: null,
      ...execution(),
    });
  const settle = () => {
    const { phase } = read();
    if (
      (phase.kind !== 'vote' &&
        phase.kind !== 'quest' &&
        phase.kind !== 'voteResult' &&
        phase.kind !== 'questResult') ||
      phase.deadlineAt === null
    ) {
      throw new Error(`[FAIL-FAST] Cannot settle Avalon ${phase.kind}`);
    }
    nowMs = phase.deadlineAt;
    apply(
      { type: 'avalon.phase.settleExpired' },
      { actor: { kind: 'system', effectId: 'effect:test' }, controlledSeat: null, ...execution() },
    );
  };
  const ackAudio = () => {
    const { isAudioPlaying, audioBatchId } = read();
    if (isAudioPlaying) asSeat({ type: 'avalon.audio.ack', audioBatchId }, 0);
  };
  const nightStep = (): AvalonNightStep | null => avalonCurrentNightStep(read());
  const seats = Array.from({ length: numberOfPlayers }, (_, seat) => seat);

  for (const seat of seats) {
    asSeat({ type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } }, seat);
  }
  asSeat({ type: 'avalon.roles.assign', gameSequence: read().gameSequence }, 0);
  if (target === 'viewing') return read();
  for (const seat of seats)
    asSeat({ type: 'avalon.role.viewed', gameSequence: read().gameSequence }, seat);
  asSeat({ type: 'avalon.game.begin', gameSequence: read().gameSequence }, 0);
  ackAudio();
  if (target === 'night') return read();
  for (let step = nightStep(); step !== null; step = nightStep()) {
    for (const seat of getAvalonNightParticipants(read().roles, step)) {
      asSeat(avalonViewNightCommand(read()), seat);
    }
    ackAudio();
  }
  const evilSeat = seats.find((seat) => {
    const role = read().roles[seat];
    return role !== undefined && isAvalonEvilRole(role);
  });
  if (evilSeat === undefined) throw new Error('[FAIL-FAST] Avalon deal has no evil seat');
  const questCount =
    typeof target === 'number'
      ? target
      : { voteResult: 1, questResult: 1, lady: 2, assassin: 3 }[target];
  for (let quest = 0; quest < questCount; quest += 1) {
    const { phase, leaderSeat } = read();
    if (phase.kind !== 'nominate') {
      throw new Error(`[FAIL-FAST] Avalon quest ${quest + 1} found ${phase.kind}`);
    }
    const team = [evilSeat, ...seats.filter((seat) => seat !== evilSeat)].slice(
      0,
      phase.requiredSize,
    );
    asSeat(
      { actionId: avalonActionId(state), type: 'avalon.team.preselect', seats: team },
      leaderSeat,
    );
    asSeat(
      { actionId: avalonActionId(state), type: 'avalon.team.propose', seats: team },
      leaderSeat,
    );
    for (const seat of seats)
      asSeat({ actionId: avalonActionId(state), type: 'avalon.team.vote', vote: 'approve' }, seat);
    settle();
    if (target === 'voteResult') return read();
    settle();
    for (const seat of team) {
      asSeat(
        {
          actionId: avalonActionId(state),
          type: 'avalon.quest.play',
          play: seat === evilSeat && target !== 'assassin' ? 'fail' : 'success',
        },
        seat,
      );
    }
    settle();
    if (target === 'questResult') return read();
    settle();
  }
  for (let proposal = 0; proposal < rejectedProposals; proposal += 1) {
    const { phase, leaderSeat } = read();
    if (phase.kind !== 'nominate') {
      throw new Error(`[FAIL-FAST] Avalon rejected proposal ${proposal + 1} found ${phase.kind}`);
    }
    const team = seats.slice(0, phase.requiredSize);
    asSeat(
      { actionId: avalonActionId(state), type: 'avalon.team.preselect', seats: team },
      leaderSeat,
    );
    asSeat(
      { actionId: avalonActionId(state), type: 'avalon.team.propose', seats: team },
      leaderSeat,
    );
    for (const seat of seats)
      asSeat({ actionId: avalonActionId(state), type: 'avalon.team.vote', vote: 'reject' }, seat);
    settle();
    settle();
  }
  if (stop === 'vote' || stop === 'quest') {
    const { phase, leaderSeat } = read();
    if (phase.kind !== 'nominate') {
      throw new Error(`[FAIL-FAST] Avalon ${stop} stop found ${phase.kind}`);
    }
    const team = seats.slice(0, phase.requiredSize);
    asSeat(
      { actionId: avalonActionId(state), type: 'avalon.team.preselect', seats: team },
      leaderSeat,
    );
    asSeat(
      { actionId: avalonActionId(state), type: 'avalon.team.propose', seats: team },
      leaderSeat,
    );
    if (stop === 'quest') {
      // The team (seat 0 among it) approved: its quest opens.
      for (const seat of seats)
        asSeat(
          { actionId: avalonActionId(state), type: 'avalon.team.vote', vote: 'approve' },
          seat,
        );
      settle();
      settle();
    }
  }
  return read();
}

export const AVALON_REVIEW_ROUNDS: ReviewTestRounds<AvalonView> = {
  lobby: () => projectAvalonStateForUser(buildAvalonTestState(), HOST_USER_ID),
  ended: () => projectAvalonStateForUser(playAvalonTestGame(3), HOST_USER_ID),
  nextRound: (ended) => {
    const next = { ...ended, gameSequence: ended.gameSequence + 1 };
    return { ...next, actionId: avalonActionId(next) };
  },
};
