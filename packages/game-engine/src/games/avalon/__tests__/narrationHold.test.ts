/**
 * Narration holds the whole table: while the night-end narration still plays (the night has
 * already handed over to the first nomination), every Avalon command either waits on the shared
 * audio gate or is refused by a gate the window can never open. The table is exhaustive over the
 * command vocabulary, so a new command fails to compile until it is classified here.
 */

import { REASON_STEP_STALE } from '../../../platform/steps';
import type { AvalonCommand } from '../commands/types';
import { AVALON_REASONS } from '../domain/decision';
import { type AvalonTestGame, game } from './avalonGameDriver';
import { currentNightActors, viewNight } from './avalonNightDriver';

interface Probe {
  /** The command, its sender, and the controlled seat, built from the window's state. */
  readonly build: (session: AvalonTestGame) => readonly [AvalonCommand, string, (number | null)?];
  /**
   * `held`: refused with the narration reason. `refused`: refused by its own gate with this reason,
   * because the window can never satisfy it. `allowed`: not game flow, commits during narration.
   */
  readonly outcome: 'held' | { readonly refused: string } | 'allowed';
}

const PHASE = { refused: AVALON_REASONS.phase } as const;

function leader(session: AvalonTestGame): string {
  return session.leaderUser();
}

function teamOfRequiredSize(session: AvalonTestGame): number[] {
  const phase = session.phase();
  if (phase.kind !== 'nominate') throw new Error('expected the first nomination');
  return Array.from({ length: phase.requiredSize }, (_, seat) => seat);
}

const PROBES = {
  'room.seat.take': {
    build: () => [{ type: 'room.seat.take', seat: 0, profile: { displayName: 'X' } }, 'outsider'],
    outcome: PHASE,
  },
  'room.seat.leave': { build: (s) => [{ type: 'room.seat.leave' }, s.seatUser(1)], outcome: PHASE },
  'room.seat.kick': { build: () => [{ type: 'room.seat.kick', seat: 1 }, 'host'], outcome: PHASE },
  'room.seat.clear': { build: () => [{ type: 'room.seat.clear' }, 'host'], outcome: PHASE },
  'room.seat.fillBots': { build: () => [{ type: 'room.seat.fillBots' }, 'host'], outcome: PHASE },
  // A seated player's own name and avatar are not game flow.
  'room.profile.update': {
    build: (s) => [
      { type: 'room.profile.update', profile: { displayName: 'Renamed' } },
      s.seatUser(1),
    ],
    outcome: 'allowed',
  },
  'avalon.config.update': {
    build: (s) => [{ type: 'avalon.config.update', config: s.state.config }, 'host'],
    outcome: PHASE,
  },
  'avalon.roles.assign': { build: () => [{ type: 'avalon.roles.assign' }, 'host'], outcome: PHASE },
  'avalon.game.begin': { build: () => [{ type: 'avalon.game.begin' }, 'host'], outcome: PHASE },
  'avalon.game.restart': {
    build: (s) => [
      { type: 'avalon.game.restart', gameSequence: s.state.gameSequence, wasEnded: false },
      'host',
    ],
    outcome: 'held',
  },
  // Every seat viewed before the night began; a repeat confirmation records nothing.
  'avalon.role.viewed': {
    build: (s) => [
      { type: 'avalon.role.viewed', gameSequence: s.state.gameSequence },
      s.seatUser(1),
    ],
    outcome: 'allowed',
  },
  'avalon.bots.markAllBotsViewed': {
    build: () => [{ type: 'avalon.bots.markAllBotsViewed' }, 'host'],
    outcome: { refused: AVALON_REASONS.noBotSeats },
  },
  'avalon.bots.markAllBotsGroupConfirmed': {
    build: () => [{ type: 'avalon.bots.markAllBotsGroupConfirmed' }, 'host'],
    outcome: PHASE,
  },
  'avalon.step.submit': {
    build: (s) => [
      {
        type: 'avalon.step.submit',
        gameSequence: s.state.gameSequence,
        submission: { stepId: 'evilReveal', serial: 0, actionKey: 'view' },
      },
      s.seatUser(1),
    ],
    // The night is over: the step mechanism refuses an answer to a step that no longer runs.
    outcome: { refused: REASON_STEP_STALE },
  },
  'avalon.audio.ack': {
    build: (s) => [s.currentAck(), 'host'],
    outcome: 'allowed',
  },
  'avalon.team.preselect': {
    build: (s) => [{ type: 'avalon.team.preselect', seats: teamOfRequiredSize(s) }, leader(s)],
    outcome: 'held',
  },
  'avalon.team.propose': {
    build: (s) => [{ type: 'avalon.team.propose', seats: teamOfRequiredSize(s) }, leader(s)],
    outcome: 'held',
  },
  'avalon.team.vote': {
    build: (s) => [{ type: 'avalon.team.vote', vote: 'approve' }, s.seatUser(1)],
    outcome: { refused: AVALON_REASONS.notVotePhase },
  },
  'avalon.quest.play': {
    build: (s) => [{ type: 'avalon.quest.play', play: 'success' }, s.seatUser(1)],
    outcome: PHASE,
  },
  'avalon.phase.retrySettle': {
    build: () => [{ type: 'avalon.phase.retrySettle' }, 'host'],
    outcome: PHASE,
  },
  'avalon.phase.settleExpired': {
    build: () => [{ type: 'avalon.phase.settleExpired' }, 'system'],
    outcome: PHASE,
  },
  'avalon.lady.check': {
    build: (s) => [{ type: 'avalon.lady.check', seat: 1 }, s.seatUser(0)],
    outcome: PHASE,
  },
  'avalon.lady.acknowledge': {
    build: (s) => [{ type: 'avalon.lady.acknowledge' }, s.seatUser(0)],
    outcome: PHASE,
  },
  'avalon.assassin.accuse': {
    build: (s) => [
      { type: 'avalon.assassin.accuse', seat: s.seatOfRole('merlin') },
      s.seatUser(s.seatOfRole('assassin')),
    ],
    outcome: PHASE,
  },
  'avalon.assassin.earlyStrike': {
    build: (s) => [
      { type: 'avalon.assassin.earlyStrike', seat: s.seatOfRole('merlin') },
      s.seatUser(s.seatOfRole('assassin')),
    ],
    outcome: 'held',
  },
} satisfies Record<AvalonCommand['type'], Probe>;

/** Plays the night through to its last view, leaving the night-end narration unacknowledged. */
function inNightEndNarration(): AvalonTestGame {
  const session = game({ numberOfPlayers: 7 });
  session.send({ type: 'avalon.roles.assign' });
  for (let seat = 0; seat < 7; seat += 1) {
    session.send(
      { type: 'avalon.role.viewed', gameSequence: session.state.gameSequence },
      session.seatUser(seat),
    );
  }
  session.send({ type: 'avalon.game.begin' });
  while (session.state.phase.kind === 'night') {
    session.ackAudio();
    for (const seat of currentNightActors(session.state)) {
      session.send(viewNight(session.state), session.seatUser(seat));
    }
  }
  expect(session.state.phase.kind).toBe('nominate');
  expect(session.state.isAudioPlaying).toBe(true);
  return session;
}

function decide(session: AvalonTestGame, probe: Probe) {
  const [command, user, seat = null] = probe.build(session);
  return user === 'system' ? session.decideSystem(command) : session.decideAs(command, user, seat);
}

describe('Avalon night-end narration hold', () => {
  it.each(Object.entries(PROBES))('%s during the night-end narration', (_type, probe: Probe) => {
    const session = inNightEndNarration();
    const decision = decide(session, probe);
    if (probe.outcome === 'allowed') {
      expect(decision.kind).toBe('commit');
      return;
    }
    expect(decision.kind).toBe('reject');
    if (decision.kind !== 'reject') return;
    expect(decision.reason).toBe(
      probe.outcome === 'held' ? AVALON_REASONS.audioPlaying : probe.outcome.refused,
    );
  });

  it('opens the nomination and the early strike once the night-end narration has played', () => {
    const session = inNightEndNarration();
    session.ackAudio();
    expect(session.state.isAudioPlaying).toBe(false);
    for (const type of ['avalon.team.preselect', 'avalon.assassin.earlyStrike'] as const) {
      expect(decide(session, PROBES[type]).kind).toBe('commit');
    }
  });
});
