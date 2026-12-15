/**
 * Narration holds the whole table: while the night-end narration still plays (the night has
 * already handed over to the first election), every Secret Hitler command either waits on the
 * shared audio gate or is refused by a gate the window can never open. The table is exhaustive
 * over the command vocabulary, so a new command fails to compile until it is classified here.
 */

import { REASON_STEP_STALE } from '../../../platform/steps';
import type { SecrethitlerCommand } from '../commands/types';
import { SECRETHITLER_REASONS } from '../domain/decision';
import { getSecrethitlerNightParticipants } from '../domain/rules';
import {
  acknowledgeAudio,
  assignAndViewAll,
  game,
  nightViewCommand,
  type SecrethitlerTestGame,
} from './secrethitlerDriver';

interface Probe {
  /** The command, its sender, and the controlled seat, built from the window's state. */
  readonly build: (
    current: SecrethitlerTestGame,
  ) => readonly [SecrethitlerCommand, string, (number | null)?];
  /**
   * `held`: refused with the narration reason. `refused`: refused by its own gate with this reason,
   * because the window can never satisfy it. `allowed`: not game flow, commits during narration.
   */
  readonly outcome: 'held' | { readonly refused: string } | 'allowed';
}

const PHASE = { refused: SECRETHITLER_REASONS.phase } as const;
const POWER = { refused: SECRETHITLER_REASONS.power } as const;

function president(current: SecrethitlerTestGame): number {
  const phase = current.session.state.phase;
  if (phase.kind !== 'election') throw new Error('expected the first election');
  return phase.presidentSeat;
}

function chancellorCandidate(current: SecrethitlerTestGame): number {
  const seat = current.session.state.livingSeats.find((living) => living !== president(current));
  if (seat === undefined) throw new Error('missing chancellor candidate');
  return seat;
}

function asPresident(
  current: SecrethitlerTestGame,
  command: SecrethitlerCommand,
): readonly [SecrethitlerCommand, string] {
  return [command, current.seatUser(president(current))];
}

const PROBES = {
  'room.seat.take': {
    build: () => [{ type: 'room.seat.take', seat: 0, profile: { displayName: 'X' } }, 'outsider'],
    outcome: PHASE,
  },
  'room.seat.leave': { build: (c) => [{ type: 'room.seat.leave' }, c.seatUser(1)], outcome: PHASE },
  'room.seat.kick': { build: () => [{ type: 'room.seat.kick', seat: 1 }, 'host'], outcome: PHASE },
  'room.seat.clear': { build: () => [{ type: 'room.seat.clear' }, 'host'], outcome: PHASE },
  'room.seat.fillBots': { build: () => [{ type: 'room.seat.fillBots' }, 'host'], outcome: PHASE },
  // A seated player's own name and avatar are not game flow.
  'room.profile.update': {
    build: (c) => [
      { type: 'room.profile.update', profile: { displayName: 'Renamed' } },
      c.seatUser(1),
    ],
    outcome: 'allowed',
  },
  'secrethitler.config.update': {
    build: (c) => [{ type: 'secrethitler.config.update', config: c.session.state.config }, 'host'],
    outcome: PHASE,
  },
  'secrethitler.roles.assign': {
    build: () => [{ type: 'secrethitler.roles.assign' }, 'host'],
    outcome: PHASE,
  },
  'secrethitler.game.begin': {
    build: () => [{ type: 'secrethitler.game.begin' }, 'host'],
    outcome: PHASE,
  },
  'secrethitler.phase.retrySettle': {
    build: () => [{ type: 'secrethitler.phase.retrySettle' }, 'host'],
    outcome: PHASE,
  },
  'secrethitler.phase.settleExpired': {
    build: () => [{ type: 'secrethitler.phase.settleExpired' }, 'system'],
    outcome: PHASE,
  },
  'secrethitler.game.restart': {
    build: (c) => [
      {
        type: 'secrethitler.game.restart',
        gameSequence: c.session.state.gameSequence,
        wasEnded: false,
      },
      'host',
    ],
    outcome: 'held',
  },
  'secrethitler.bots.markAllBotsViewed': {
    build: () => [{ type: 'secrethitler.bots.markAllBotsViewed' }, 'host'],
    outcome: { refused: SECRETHITLER_REASONS.noBotSeats },
  },
  'secrethitler.bots.markAllBotsGroupConfirmed': {
    build: () => [{ type: 'secrethitler.bots.markAllBotsGroupConfirmed' }, 'host'],
    outcome: PHASE,
  },
  'secrethitler.audio.ack': {
    build: (c) => [
      { type: 'secrethitler.audio.ack', audioBatchId: c.session.state.audioBatchId },
      'host',
    ],
    outcome: 'allowed',
  },
  // Every seat viewed before the night began; a repeat confirmation records nothing.
  'secrethitler.role.viewed': {
    build: (c) => [
      { type: 'secrethitler.role.viewed', gameSequence: c.session.state.gameSequence },
      c.seatUser(1),
    ],
    outcome: 'allowed',
  },
  'secrethitler.step.submit': {
    build: (c) => [
      {
        type: 'secrethitler.step.submit',
        gameSequence: c.session.state.gameSequence,
        submission: { stepId: 'evilReveal', serial: 0, actionKey: 'view' },
      },
      c.seatUser(1),
    ],
    // The night is over: the step mechanism refuses an answer to a step that no longer runs.
    outcome: { refused: REASON_STEP_STALE },
  },
  'secrethitler.government.preselect': {
    build: (c) =>
      asPresident(c, {
        type: 'secrethitler.government.preselect',
        chancellorSeatId: chancellorCandidate(c),
      }),
    outcome: 'held',
  },
  'secrethitler.government.nominate': {
    build: (c) =>
      asPresident(c, {
        type: 'secrethitler.government.nominate',
        chancellorSeatId: chancellorCandidate(c),
      }),
    outcome: 'held',
  },
  'secrethitler.government.castVote': {
    build: (c) => [{ type: 'secrethitler.government.castVote', vote: 'ja' }, c.seatUser(1)],
    outcome: PHASE,
  },
  'secrethitler.policy.presidentDiscard': {
    build: (c) =>
      asPresident(c, { type: 'secrethitler.policy.presidentDiscard', policy: 'liberal' }),
    outcome: PHASE,
  },
  'secrethitler.policy.chancellorResolve': {
    build: (c) => [
      { type: 'secrethitler.policy.chancellorResolve', action: 'veto' },
      c.seatUser(chancellorCandidate(c)),
    ],
    outcome: PHASE,
  },
  'secrethitler.policy.vetoRespond': {
    build: (c) => asPresident(c, { type: 'secrethitler.policy.vetoRespond', approve: true }),
    outcome: PHASE,
  },
  'secrethitler.action.investigate': {
    build: (c) =>
      asPresident(c, {
        type: 'secrethitler.action.investigate',
        targetSeatId: chancellorCandidate(c),
      }),
    outcome: POWER,
  },
  'secrethitler.action.acknowledgeInvestigation': {
    build: (c) => asPresident(c, { type: 'secrethitler.action.acknowledgeInvestigation' }),
    outcome: PHASE,
  },
  'secrethitler.action.specialElection': {
    build: (c) =>
      asPresident(c, {
        type: 'secrethitler.action.specialElection',
        targetSeatId: chancellorCandidate(c),
      }),
    outcome: POWER,
  },
  'secrethitler.action.execute': {
    build: (c) =>
      asPresident(c, { type: 'secrethitler.action.execute', targetSeatId: chancellorCandidate(c) }),
    outcome: POWER,
  },
  'secrethitler.action.acknowledgePolicyPeek': {
    build: (c) => asPresident(c, { type: 'secrethitler.action.acknowledgePolicyPeek' }),
    outcome: POWER,
  },
} satisfies Record<SecrethitlerCommand['type'], Probe>;

/** Plays the night through to its last view, leaving the night-end narration unacknowledged. */
function inNightEndNarration(): SecrethitlerTestGame {
  const current = game(7);
  assignAndViewAll(current);
  current.send({ type: 'secrethitler.game.begin' });
  acknowledgeAudio(current);
  for (const seat of getSecrethitlerNightParticipants(current.session.state)) {
    current.send(nightViewCommand(current.session.state), current.seatUser(seat));
  }
  expect(current.session.state.phase.kind).toBe('election');
  expect(current.session.state.isAudioPlaying).toBe(true);
  return current;
}

function decide(current: SecrethitlerTestGame, probe: Probe) {
  const [command, user, seat = null] = probe.build(current);
  return user === 'system'
    ? current.session.decideAs(command, current.session.systemContext('settle-effect'))
    : current.session.decide(command, user, seat);
}

describe('Secret Hitler night-end narration hold', () => {
  it.each(Object.entries(PROBES))('%s during the night-end narration', (_type, probe: Probe) => {
    const current = inNightEndNarration();
    const decision = decide(current, probe);
    if (probe.outcome === 'allowed') {
      expect(decision.kind).toBe('commit');
      return;
    }
    expect(decision.kind).toBe('reject');
    if (decision.kind !== 'reject') return;
    expect(decision.reason).toBe(
      probe.outcome === 'held' ? SECRETHITLER_REASONS.audioPlaying : probe.outcome.refused,
    );
  });

  it('opens the nomination once the night-end narration has played', () => {
    const current = inNightEndNarration();
    acknowledgeAudio(current);
    expect(current.session.state.isAudioPlaying).toBe(false);
    expect(decide(current, PROBES['secrethitler.government.preselect']).kind).toBe('commit');
  });
});
