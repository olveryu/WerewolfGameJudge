/**
 * Narration holds the whole table: while narration plays — a night step's narration, or the
 * night-end narration that carries into the first nomination — every held Avalon command is
 * refused with the narration reason before any game rule runs, and each exempt command reaches
 * its own gates. The table classifies the whole command vocabulary, public and internal, so a new
 * command fails to compile until it is classified here, independently of the engine's policy.
 */

import { avalonActionId } from '../commands/actionId';
import type { AvalonCommand } from '../commands/types';
import { AVALON_REASONS } from '../domain/decision';
import { type AvalonTestGame, game } from './avalonGameDriver';
import { currentNightActors, viewNight } from './avalonNightDriver';

type Window = 'nightStep' | 'nightEnd';

/** `allowed`: commits during narration. `refused`: refused by its own gate with this reason. */
type ExemptOutcome = 'allowed' | { readonly refused: string };

interface Probe {
  /** The command, its sender, and the controlled seat, built from the window's state. */
  readonly build: (session: AvalonTestGame) => readonly [AvalonCommand, string, (number | null)?];
  /** `held` waits for narration; `exempt` lists what its own gates decide in each window. */
  readonly hold: 'held' | { readonly exempt: Readonly<Record<Window, ExemptOutcome>> };
}

const NOT_EXPIRABLE = { refused: AVALON_REASONS.phase } as const;

const PROBES = {
  'room.seat.take': {
    build: () => [{ type: 'room.seat.take', seat: 0, profile: { displayName: 'X' } }, 'outsider'],
    hold: 'held',
  },
  'room.seat.leave': { build: (s) => [{ type: 'room.seat.leave' }, s.seatUser(1)], hold: 'held' },
  'room.seat.kick': { build: () => [{ type: 'room.seat.kick', seat: 1 }, 'host'], hold: 'held' },
  'room.seat.clear': { build: () => [{ type: 'room.seat.clear' }, 'host'], hold: 'held' },
  'room.seat.fillBots': { build: () => [{ type: 'room.seat.fillBots' }, 'host'], hold: 'held' },
  // A seated player's own name and avatar are account data, not a table action.
  'room.profile.update': {
    build: (s) => [
      { type: 'room.profile.update', profile: { displayName: 'Renamed' } },
      s.seatUser(1),
    ],
    hold: { exempt: { nightStep: 'allowed', nightEnd: 'allowed' } },
  },
  'avalon.config.update': {
    build: (s) => [{ type: 'avalon.config.update', config: s.state.config }, 'host'],
    hold: 'held',
  },
  'avalon.roles.assign': {
    build: () => [{ type: 'avalon.roles.assign', gameSequence: 0 }, 'host'],
    hold: 'held',
  },
  'avalon.game.begin': {
    build: () => [{ type: 'avalon.game.begin', gameSequence: 1 }, 'host'],
    hold: 'held',
  },
  'avalon.game.restart': {
    build: (s) => [
      { type: 'avalon.game.restart', gameSequence: s.state.gameSequence, wasEnded: false },
      'host',
    ],
    hold: 'held',
  },
  'avalon.role.viewed': {
    build: (s) => [
      { type: 'avalon.role.viewed', gameSequence: s.state.gameSequence },
      s.seatUser(1),
    ],
    hold: 'held',
  },
  'avalon.bots.markAllBotsViewed': {
    build: () => [{ type: 'avalon.bots.markAllBotsViewed', gameSequence: 1 }, 'host'],
    hold: 'held',
  },
  'avalon.bots.markAllBotsGroupConfirmed': {
    build: () => [{ type: 'avalon.bots.markAllBotsGroupConfirmed' }, 'host'],
    hold: 'held',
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
    hold: 'held',
  },
  // The host's ack is what ends the narration.
  'avalon.audio.ack': {
    build: (s) => [s.currentAck(), 'host'],
    hold: { exempt: { nightStep: 'allowed', nightEnd: 'allowed' } },
  },
  'avalon.team.preselect': {
    build: (s) => [
      { actionId: avalonActionId(s.state), type: 'avalon.team.preselect', seats: [0, 1] },
      s.seatUser(0),
    ],
    hold: 'held',
  },
  'avalon.team.propose': {
    build: (s) => [
      { actionId: avalonActionId(s.state), type: 'avalon.team.propose', seats: [0, 1] },
      s.seatUser(0),
    ],
    hold: 'held',
  },
  'avalon.team.vote': {
    build: (s) => [
      { actionId: avalonActionId(s.state), type: 'avalon.team.vote', vote: 'approve' },
      s.seatUser(1),
    ],
    hold: 'held',
  },
  'avalon.quest.play': {
    build: (s) => [
      { actionId: avalonActionId(s.state), type: 'avalon.quest.play', play: 'success' },
      s.seatUser(1),
    ],
    hold: 'held',
  },
  // The settle clock decides by its own guards; no narrated window carries a settle deadline.
  'avalon.phase.retrySettle': {
    build: () => [{ type: 'avalon.phase.retrySettle' }, 'host'],
    hold: { exempt: { nightStep: NOT_EXPIRABLE, nightEnd: NOT_EXPIRABLE } },
  },
  'avalon.phase.settleExpired': {
    build: () => [{ type: 'avalon.phase.settleExpired' }, 'system'],
    hold: { exempt: { nightStep: NOT_EXPIRABLE, nightEnd: NOT_EXPIRABLE } },
  },
  'avalon.lady.check': {
    build: (s) => [
      { actionId: avalonActionId(s.state), type: 'avalon.lady.check', seat: 1 },
      s.seatUser(0),
    ],
    hold: 'held',
  },
  'avalon.lady.acknowledge': {
    build: (s) => [
      { actionId: avalonActionId(s.state), type: 'avalon.lady.acknowledge' },
      s.seatUser(0),
    ],
    hold: 'held',
  },
  'avalon.assassin.accuse': {
    build: (s) => [
      {
        actionId: avalonActionId(s.state),
        type: 'avalon.assassin.accuse',
        seat: s.seatOfRole('merlin'),
      },
      s.seatUser(s.seatOfRole('assassin')),
    ],
    hold: 'held',
  },
  'avalon.assassin.earlyStrike': {
    build: (s) => [
      {
        actionId: avalonActionId(s.state),
        type: 'avalon.assassin.earlyStrike',
        seat: s.seatOfRole('merlin'),
      },
      s.seatUser(s.seatOfRole('assassin')),
    ],
    hold: 'held',
  },
} satisfies Record<AvalonCommand['type'], Probe>;

/** Begins the game and stops with the first night step's narration still playing. */
function inNightStepNarration(): AvalonTestGame {
  const session = game({ numberOfPlayers: 7 });
  session.send({ type: 'avalon.roles.assign', gameSequence: 0 });
  for (let seat = 0; seat < 7; seat += 1) {
    session.send(
      { type: 'avalon.role.viewed', gameSequence: session.state.gameSequence },
      session.seatUser(seat),
    );
  }
  session.send({ type: 'avalon.game.begin', gameSequence: 1 });
  expect(session.state.phase.kind).toBe('night');
  expect(session.state.isAudioPlaying).toBe(true);
  return session;
}

/** Plays the night through to its last view, leaving the night-end narration unacknowledged. */
function inNightEndNarration(): AvalonTestGame {
  const session = inNightStepNarration();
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

const WINDOWS: Readonly<Record<Window, () => AvalonTestGame>> = {
  nightStep: inNightStepNarration,
  nightEnd: inNightEndNarration,
};

function decide(
  session: AvalonTestGame,
  command: AvalonCommand,
  user: string,
  seat: number | null,
) {
  return user === 'system' ? session.decideSystem(command) : session.decideAs(command, user, seat);
}

describe('Avalon narration hold', () => {
  for (const window of ['nightStep', 'nightEnd'] as const) {
    it.each(Object.entries(PROBES))(`%s during the ${window} narration`, (_type, probe: Probe) => {
      const session = WINDOWS[window]();
      const [command, user, seat = null] = probe.build(session);
      const decision = decide(session, command, user, seat);
      const outcome = probe.hold === 'held' ? 'held' : probe.hold.exempt[window];
      if (outcome === 'allowed') {
        expect(decision.kind).toBe('commit');
        if (decision.kind === 'commit') expect(decision.events.length).toBeGreaterThan(0);
        return;
      }
      expect(decision).toMatchObject({
        kind: 'reject',
        reason: outcome === 'held' ? AVALON_REASONS.audioPlaying : outcome.refused,
      });
    });
  }

  it('opens the nomination and the early strike once the night-end narration has played', () => {
    const session = inNightEndNarration();
    session.ackAudio();
    expect(session.state.isAudioPlaying).toBe(false);
    const phase = session.phase();
    if (phase.kind !== 'nominate') throw new Error('expected the first nomination');
    const team = Array.from({ length: phase.requiredSize }, (_, seat) => seat);
    const assassin = session.seatUser(session.seatOfRole('assassin'));
    const merlin = session.seatOfRole('merlin');
    expect(
      session.decideAs(
        { actionId: avalonActionId(session.state), type: 'avalon.team.preselect', seats: team },
        session.leaderUser(),
      ).kind,
    ).toBe('commit');
    expect(
      session.decideAs(
        {
          actionId: avalonActionId(session.state),
          type: 'avalon.assassin.earlyStrike',
          seat: merlin,
        },
        assassin,
      ).kind,
    ).toBe('commit');
  });
});
