/**
 * Narration holds the whole table: while narration plays — the first night's narration, or the
 * night-end narration that carries into the first election — every held Secret Hitler command is
 * refused with the narration reason before any game rule runs, and each exempt command reaches
 * its own gates. The table classifies the whole command vocabulary, public and internal, so a new
 * command fails to compile until it is classified here, independently of the engine's policy.
 */

import { secrethitlerActionId } from '../commands/actionId';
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

type Window = 'night' | 'nightEnd';

/** `allowed`: commits during narration. `refused`: refused by its own gate with this reason. */
type ExemptOutcome = 'allowed' | { readonly refused: string };

interface Probe {
  /** The command, its sender, and the controlled seat, built from the window's state. */
  readonly build: (
    current: SecrethitlerTestGame,
  ) => readonly [SecrethitlerCommand, string, (number | null)?];
  /** `held` waits for narration; `exempt` lists what its own gates decide in each window. */
  readonly hold: 'held' | { readonly exempt: Readonly<Record<Window, ExemptOutcome>> };
}

const NOT_EXPIRABLE = { refused: SECRETHITLER_REASONS.phase } as const;

const PROBES = {
  'room.seat.take': {
    build: () => [{ type: 'room.seat.take', seat: 0, profile: { displayName: 'X' } }, 'outsider'],
    hold: 'held',
  },
  'room.seat.leave': { build: (c) => [{ type: 'room.seat.leave' }, c.seatUser(1)], hold: 'held' },
  'room.seat.kick': { build: () => [{ type: 'room.seat.kick', seat: 1 }, 'host'], hold: 'held' },
  'room.seat.clear': { build: () => [{ type: 'room.seat.clear' }, 'host'], hold: 'held' },
  'room.seat.fillBots': { build: () => [{ type: 'room.seat.fillBots' }, 'host'], hold: 'held' },
  // A seated player's own name and avatar are account data, not a table action.
  'room.profile.update': {
    build: (c) => [
      { type: 'room.profile.update', profile: { displayName: 'Renamed' } },
      c.seatUser(1),
    ],
    hold: { exempt: { night: 'allowed', nightEnd: 'allowed' } },
  },
  'secrethitler.config.update': {
    build: (c) => [{ type: 'secrethitler.config.update', config: c.session.state.config }, 'host'],
    hold: 'held',
  },
  'secrethitler.roles.assign': {
    build: () => [{ type: 'secrethitler.roles.assign', gameSequence: 0 }, 'host'],
    hold: 'held',
  },
  'secrethitler.game.begin': {
    build: () => [{ type: 'secrethitler.game.begin', gameSequence: 1 }, 'host'],
    hold: 'held',
  },
  // The settle clock decides by its own guards; no narrated window carries a settle deadline.
  'secrethitler.phase.retrySettle': {
    build: () => [{ type: 'secrethitler.phase.retrySettle' }, 'host'],
    hold: { exempt: { night: NOT_EXPIRABLE, nightEnd: NOT_EXPIRABLE } },
  },
  'secrethitler.phase.settleExpired': {
    build: () => [{ type: 'secrethitler.phase.settleExpired' }, 'system'],
    hold: { exempt: { night: NOT_EXPIRABLE, nightEnd: NOT_EXPIRABLE } },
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
    hold: 'held',
  },
  'secrethitler.bots.markAllBotsViewed': {
    build: () => [{ type: 'secrethitler.bots.markAllBotsViewed', gameSequence: 1 }, 'host'],
    hold: 'held',
  },
  'secrethitler.bots.markAllBotsGroupConfirmed': {
    build: () => [{ type: 'secrethitler.bots.markAllBotsGroupConfirmed' }, 'host'],
    hold: 'held',
  },
  // The host's ack is what ends the narration.
  'secrethitler.audio.ack': {
    build: (c) => [
      { type: 'secrethitler.audio.ack', audioBatchId: c.session.state.audioBatchId },
      'host',
    ],
    hold: { exempt: { night: 'allowed', nightEnd: 'allowed' } },
  },
  'secrethitler.role.viewed': {
    build: (c) => [
      { type: 'secrethitler.role.viewed', gameSequence: c.session.state.gameSequence },
      c.seatUser(1),
    ],
    hold: 'held',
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
    hold: 'held',
  },
  'secrethitler.government.preselect': {
    build: (c) => [
      {
        actionId: secrethitlerActionId(c.session.state),
        type: 'secrethitler.government.preselect',
        chancellorSeatId: 1,
      },
      c.seatUser(0),
    ],
    hold: 'held',
  },
  'secrethitler.government.nominate': {
    build: (c) => [
      {
        actionId: secrethitlerActionId(c.session.state),
        type: 'secrethitler.government.nominate',
        chancellorSeatId: 1,
      },
      c.seatUser(0),
    ],
    hold: 'held',
  },
  'secrethitler.government.castVote': {
    build: (c) => [
      {
        actionId: secrethitlerActionId(c.session.state),
        type: 'secrethitler.government.castVote',
        vote: 'ja',
      },
      c.seatUser(1),
    ],
    hold: 'held',
  },
  'secrethitler.policy.presidentDiscard': {
    build: (c) => [
      {
        actionId: secrethitlerActionId(c.session.state),
        type: 'secrethitler.policy.presidentDiscard',
        policy: 'liberal',
      },
      c.seatUser(0),
    ],
    hold: 'held',
  },
  'secrethitler.policy.chancellorResolve': {
    build: (c) => [
      {
        actionId: secrethitlerActionId(c.session.state),
        type: 'secrethitler.policy.chancellorResolve',
        action: 'veto',
      },
      c.seatUser(1),
    ],
    hold: 'held',
  },
  'secrethitler.policy.vetoRespond': {
    build: (c) => [
      {
        actionId: secrethitlerActionId(c.session.state),
        type: 'secrethitler.policy.vetoRespond',
        approve: true,
      },
      c.seatUser(0),
    ],
    hold: 'held',
  },
  'secrethitler.action.investigate': {
    build: (c) => [
      {
        actionId: secrethitlerActionId(c.session.state),
        type: 'secrethitler.action.investigate',
        targetSeatId: 1,
      },
      c.seatUser(0),
    ],
    hold: 'held',
  },
  'secrethitler.action.acknowledgeInvestigation': {
    build: (c) => [
      {
        actionId: secrethitlerActionId(c.session.state),
        type: 'secrethitler.action.acknowledgeInvestigation',
      },
      c.seatUser(0),
    ],
    hold: 'held',
  },
  'secrethitler.action.specialElection': {
    build: (c) => [
      {
        actionId: secrethitlerActionId(c.session.state),
        type: 'secrethitler.action.specialElection',
        targetSeatId: 1,
      },
      c.seatUser(0),
    ],
    hold: 'held',
  },
  'secrethitler.action.execute': {
    build: (c) => [
      {
        actionId: secrethitlerActionId(c.session.state),
        type: 'secrethitler.action.execute',
        targetSeatId: 1,
      },
      c.seatUser(0),
    ],
    hold: 'held',
  },
  'secrethitler.action.acknowledgePolicyPeek': {
    build: (c) => [
      {
        actionId: secrethitlerActionId(c.session.state),
        type: 'secrethitler.action.acknowledgePolicyPeek',
      },
      c.seatUser(0),
    ],
    hold: 'held',
  },
} satisfies Record<SecrethitlerCommand['type'], Probe>;

/** Begins the game and stops with the first night's narration still playing. */
function inNightNarration(): SecrethitlerTestGame {
  const current = game(7);
  assignAndViewAll(current);
  current.send({ type: 'secrethitler.game.begin', gameSequence: 1 });
  expect(current.session.state.phase.kind).toBe('night');
  expect(current.session.state.isAudioPlaying).toBe(true);
  return current;
}

/** Plays the night through to its last view, leaving the night-end narration unacknowledged. */
function inNightEndNarration(): SecrethitlerTestGame {
  const current = inNightNarration();
  acknowledgeAudio(current);
  for (const seat of getSecrethitlerNightParticipants(current.session.state)) {
    current.send(nightViewCommand(current.session.state), current.seatUser(seat));
  }
  expect(current.session.state.phase.kind).toBe('election');
  expect(current.session.state.isAudioPlaying).toBe(true);
  return current;
}

const WINDOWS: Readonly<Record<Window, () => SecrethitlerTestGame>> = {
  night: inNightNarration,
  nightEnd: inNightEndNarration,
};

function decide(
  current: SecrethitlerTestGame,
  command: SecrethitlerCommand,
  user: string,
  seat: number | null,
) {
  return user === 'system'
    ? current.session.decideAs(command, current.session.systemContext('settle-effect'))
    : current.session.decide(command, user, seat);
}

describe('Secret Hitler narration hold', () => {
  for (const window of ['night', 'nightEnd'] as const) {
    it.each(Object.entries(PROBES))(`%s during the ${window} narration`, (_type, probe: Probe) => {
      const current = WINDOWS[window]();
      const [command, user, seat = null] = probe.build(current);
      const decision = decide(current, command, user, seat);
      const outcome = probe.hold === 'held' ? 'held' : probe.hold.exempt[window];
      if (outcome === 'allowed') {
        expect(decision.kind).toBe('commit');
        if (decision.kind === 'commit') expect(decision.events.length).toBeGreaterThan(0);
        return;
      }
      expect(decision).toMatchObject({
        kind: 'reject',
        reason: outcome === 'held' ? SECRETHITLER_REASONS.audioPlaying : outcome.refused,
      });
    });
  }

  it('opens the nomination once the night-end narration has played', () => {
    const current = inNightEndNarration();
    acknowledgeAudio(current);
    expect(current.session.state.isAudioPlaying).toBe(false);
    const phase = current.session.state.phase;
    if (phase.kind !== 'election') throw new Error('expected the first election');
    const chancellor = current.session.state.livingSeats.find(
      (seat) => seat !== phase.presidentSeat,
    );
    if (chancellor === undefined) throw new Error('missing chancellor candidate');
    const decision = current.session.decide(
      {
        actionId: secrethitlerActionId(current.session.state),
        type: 'secrethitler.government.preselect',
        chancellorSeatId: chancellor,
      },
      current.seatUser(phase.presidentSeat),
      null,
    );
    expect(decision.kind).toBe('commit');
  });
});
