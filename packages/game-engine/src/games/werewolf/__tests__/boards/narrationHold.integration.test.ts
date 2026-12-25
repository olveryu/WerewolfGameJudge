/**
 * Narration holds the whole table: while narration plays — the first night's narration, or the
 * closing narration of the night that carries into the sheriff election or the ended game — every
 * held Werewolf command is refused with the narration reason before any game rule runs, and each
 * exempt command reaches its own gates. The table classifies the whole command vocabulary, public
 * and internal, so a new command fails to compile until it is classified here, independently of
 * the engine's policy.
 */

import type { WerewolfCommand } from '../../commands/types';
import {
  GameStatus,
  type RoleId,
  sheriffDecisionId,
  type WerewolfInternalCommand,
  type WerewolfPublicCommand,
} from '../../public';
import type { GameContext } from './gameContext';
import { createGame } from './gameFactory';
import { driveNightToClosingNarration } from './nightDriver';

const HELD = 'forbidden_while_audio_playing';

type Window = 'night' | 'sheriffElection' | 'ended';
const WINDOW_NAMES = ['night', 'sheriffElection', 'ended'] as const;

/**
 * `allowed`: commits a change during narration. `refused`: refused by its own gate with this
 * reason, because the window can never satisfy it.
 */
type ExemptOutcome = 'allowed' | { readonly refused: string };

type Channel =
  | { readonly seat: number; readonly build: (context: GameContext) => WerewolfPublicCommand }
  | { readonly seat: 'system'; readonly build: (context: GameContext) => WerewolfInternalCommand };

type Probe = Channel & {
  /** `held` waits for narration; `exempt` lists what its own gates decide in each window. */
  readonly hold: 'held' | { readonly exempt: Readonly<Record<Window, ExemptOutcome>> };
};

const ALLOWED = { night: 'allowed', sheriffElection: 'allowed', ended: 'allowed' } as const;
/** The first night step runs without an armed deadline; the day windows carry no deadline. */
const NOT_SETTLEABLE = {
  night: { refused: 'deadline_not_reached' },
  sheriffElection: { refused: 'phase_not_expirable' },
  ended: { refused: 'phase_not_expirable' },
} as const;

const ROLES: RoleId[] = [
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
  'maskedMan',
  'guard',
];

const sequence = (context: GameContext) => context.getGameState().gameSequence;

const PROBES = {
  'room.seat.take': {
    seat: 0,
    build: () => ({ type: 'room.seat.take', seat: 1, profile: { displayName: 'X' } }),
    hold: 'held',
  },
  'room.seat.leave': { seat: 1, build: () => ({ type: 'room.seat.leave' }), hold: 'held' },
  'room.seat.kick': { seat: 0, build: () => ({ type: 'room.seat.kick', seat: 1 }), hold: 'held' },
  'room.seat.clear': { seat: 0, build: () => ({ type: 'room.seat.clear' }), hold: 'held' },
  'room.seat.fillBots': { seat: 0, build: () => ({ type: 'room.seat.fillBots' }), hold: 'held' },
  // A seated player's own name and avatar are account data, not a table action.
  'room.profile.update': {
    seat: 1,
    build: () => ({ type: 'room.profile.update', profile: { displayName: 'Renamed' } }),
    hold: { exempt: ALLOWED },
  },
  'werewolf.roles.assign': {
    seat: 0,
    build: (context) => ({ type: 'werewolf.roles.assign', gameSequence: sequence(context) }),
    hold: 'held',
  },
  'werewolf.game.restart': {
    seat: 0,
    build: (context) => ({
      type: 'werewolf.game.restart',
      gameSequence: sequence(context),
      wasEnded: context.getGameState().status === GameStatus.Ended,
    }),
    hold: 'held',
  },
  'werewolf.mvp.select': {
    seat: 0,
    build: (context) => {
      const state = context.getGameState();
      const mvp = state.startingParticipants?.[1];
      if (mvp === undefined) throw new Error('missing starting participant');
      return {
        type: 'werewolf.mvp.select',
        selection: {
          roleRevealRandomNonce: state.roleRevealRandomNonce ?? null,
          mvpUserId: mvp.userId,
        },
      };
    },
    hold: 'held',
  },
  'werewolf.bots.markAllBotsViewed': {
    seat: 0,
    build: () => ({ type: 'werewolf.bots.markAllBotsViewed' }),
    hold: 'held',
  },
  'werewolf.step.submit': {
    seat: 4,
    build: (context) => ({
      type: 'werewolf.step.submit',
      gameSequence: sequence(context),
      submission: { stepId: 'wolfKill', serial: 0, actionKey: 'wolfKill' },
    }),
    hold: 'held',
  },
  'werewolf.step.ackBots': {
    seat: 0,
    build: (context) => ({
      type: 'werewolf.step.ackBots',
      gameSequence: sequence(context),
      stepId: 'wolfKill',
      serial: 0,
    }),
    hold: 'held',
  },
  'werewolf.role.viewed': {
    seat: 1,
    build: (context) => ({ type: 'werewolf.role.viewed', gameSequence: sequence(context) }),
    hold: 'held',
  },
  'werewolf.config.update': {
    seat: 0,
    build: () => ({ type: 'werewolf.config.update', templateRoles: ROLES }),
    hold: 'held',
  },
  'werewolf.review.share': {
    seat: 0,
    build: (context) => ({
      type: 'werewolf.review.share',
      gameSequence: sequence(context),
      allowedSeats: [1],
    }),
    hold: 'held',
  },
  'werewolf.lastNightInfo.confirm': {
    seat: 0,
    build: (context) => ({
      type: 'werewolf.lastNightInfo.confirm',
      gameSequence: sequence(context),
    }),
    hold: 'held',
  },
  'werewolf.board.nominate': {
    seat: 1,
    build: () => ({ type: 'werewolf.board.nominate', displayName: 'Board', roles: ROLES }),
    hold: 'held',
  },
  'werewolf.board.upvote': {
    seat: 1,
    build: () => ({ type: 'werewolf.board.upvote', targetUserId: 'host' }),
    hold: 'held',
  },
  'werewolf.board.withdraw': {
    seat: 1,
    build: () => ({ type: 'werewolf.board.withdraw' }),
    hold: 'held',
  },
  'werewolf.game.begin': {
    seat: 0,
    build: (context) => ({ type: 'werewolf.game.begin', gameSequence: sequence(context) }),
    hold: 'held',
  },
  'werewolf.sheriff.register': {
    seat: 1,
    build: (context) => {
      const state = context.getGameState();
      return {
        type: 'werewolf.sheriff.register',
        decisionId: state.sheriffElection ? sheriffDecisionId(state) : 'stale',
      };
    },
    hold: 'held',
  },
  'werewolf.sheriff.cancelRegistration': {
    seat: 1,
    build: () => ({ type: 'werewolf.sheriff.cancelRegistration', decisionId: 'stale' }),
    hold: 'held',
  },
  'werewolf.sheriff.withdraw': {
    seat: 1,
    build: () => ({ type: 'werewolf.sheriff.withdraw', decisionId: 'stale' }),
    hold: 'held',
  },
  'werewolf.sheriff.vote': {
    seat: 1,
    build: () => ({ type: 'werewolf.sheriff.vote', targetSeat: null, decisionId: 'stale' }),
    hold: 'held',
  },
  'werewolf.sheriff.advance': {
    seat: 0,
    build: () => ({ type: 'werewolf.sheriff.advance', decisionId: 'stale' }),
    hold: 'held',
  },
  'werewolf.sheriff.endBySelfDestruct': {
    seat: 0,
    build: () => ({ type: 'werewolf.sheriff.endBySelfDestruct', decisionId: 'stale' }),
    hold: 'held',
  },
  // The host's ack is what ends the narration.
  'werewolf.audio.ack': {
    seat: 0,
    build: (context) => ({
      type: 'werewolf.audio.ack',
      audioBatchId: context.getGameState().audioBatchId,
    }),
    hold: { exempt: ALLOWED },
  },
  // The settle clock decides by its own guards; no narrated window carries an expirable deadline.
  'werewolf.phase.retrySettle': {
    seat: 0,
    build: () => ({ type: 'werewolf.phase.retrySettle', decisionId: 'expired' }),
    hold: { exempt: NOT_SETTLEABLE },
  },
  'werewolf.phase.settleExpired': {
    seat: 'system',
    build: () => ({ type: 'werewolf.phase.settleExpired' }),
    hold: { exempt: NOT_SETTLEABLE },
  },
  // The system's level refresh only updates seat badges.
  'werewolf.growth.applyRosterLevels': {
    seat: 'system',
    build: () => ({ type: 'werewolf.growth.applyRosterLevels', levels: { player_1: 3 } }),
    hold: { exempt: ALLOWED },
  },
} satisfies Record<WerewolfCommand['type'], Probe>;

function createTable(window: Window, holdInitialNarration: boolean): GameContext {
  return createGame(ROLES, new Map(ROLES.map((roleId, seat) => [seat, roleId])), {
    isSheriffElectionEnabled: window === 'sheriffElection',
    holdInitialNarration,
  });
}

/** Stops with the window's narration still playing (not acknowledged). */
function inNarration(window: Window): GameContext {
  if (window === 'night') {
    const context = createTable(window, true);
    expect(context.getGameState().status).toBe(GameStatus.Ongoing);
    expect(context.getGameState().isAudioPlaying).toBe(true);
    return context;
  }
  const context = createTable(window, false);
  driveNightToClosingNarration(context, { wolfKill: { actionKey: 'wolfKill', seats: [1] } });
  expect(context.getGameState().status).toBe(
    window === 'sheriffElection' ? GameStatus.Day : GameStatus.Ended,
  );
  return context;
}

function dispatch(context: GameContext, probe: Probe) {
  return probe.seat === 'system'
    ? context.dispatchSystem(probe.build(context))
    : context.dispatchAsSeat(probe.seat, probe.build(context));
}

function expectOutcome(context: GameContext, probe: Probe, outcome: 'held' | ExemptOutcome): void {
  const revision = context.getRevision();
  const result = dispatch(context, probe);
  if (outcome === 'allowed') {
    expect(result.kind).toBe('committed');
    if (result.kind === 'committed') expect(result.outcome.kind).not.toBe('domainRejected');
    expect(context.getRevision()).toBe(revision + 1);
    return;
  }
  expect(result).toMatchObject({
    kind: 'rejected',
    reason: outcome === 'held' ? HELD : outcome.refused,
  });
}

describe('Werewolf narration hold', () => {
  for (const window of WINDOW_NAMES) {
    it.each(Object.entries(PROBES))(`%s during the ${window} narration`, (_type, probe: Probe) => {
      const outcome = probe.hold === 'held' ? 'held' : probe.hold.exempt[window];
      expectOutcome(inNarration(window), probe, outcome);
    });
  }

  it('publishes the night and shares the review once the closing narration has played', () => {
    for (const window of ['sheriffElection', 'ended'] as const) {
      const context = inNarration(window);
      context.acknowledgePendingAudioOrThrow('closing narration played');
      for (const type of ['werewolf.lastNightInfo.confirm', 'werewolf.review.share'] as const) {
        expectOutcome(context, PROBES[type], 'allowed');
      }
    }
  });

  it('opens the sheriff registration once the closing narration has played', () => {
    const context = inNarration('sheriffElection');
    context.acknowledgePendingAudioOrThrow('closing narration played');
    expectOutcome(context, PROBES['werewolf.sheriff.register'], 'allowed');
  });

  it('records the MVP once the closing narration has played', () => {
    const context = inNarration('ended');
    context.acknowledgePendingAudioOrThrow('closing narration played');
    expectOutcome(context, PROBES['werewolf.mvp.select'], 'allowed');
  });
});
