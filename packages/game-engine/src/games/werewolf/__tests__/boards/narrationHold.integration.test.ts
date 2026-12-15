/**
 * Narration holds the whole table: while the closing narration of the night still plays (the
 * night has already handed over to the sheriff election or to the ended game), every Werewolf
 * player command either waits on the shared audio gate or is refused by a gate the window can
 * never open. The table is exhaustive over the public command vocabulary, so a new command fails
 * to compile until it is classified here. Internal commands run only on the system channel.
 */

import { REASON_GAME_IN_PROGRESS } from '../../../../platform/protocol/reasons';
import { REASON_STEP_STALE } from '../../../../platform/steps';
import { GameStatus, type RoleId, type WerewolfPublicCommand } from '../../public';
import type { GameContext } from './gameContext';
import { createGame } from './gameFactory';
import { driveNightToClosingNarration } from './nightDriver';

const HELD = 'forbidden_while_audio_playing';
const STATUS = 'invalid_status';

type Window = 'sheriffElection' | 'ended';

/**
 * `held`: refused with the narration reason. `refused`: refused by its own gate with this reason,
 * because the window can never satisfy it. `allowed`: not game flow, commits during narration.
 * `noop`: commits nothing (a repeat confirmation).
 */
type Outcome = 'held' | 'allowed' | 'noop' | { readonly refused: string };

interface Probe {
  readonly seat: number;
  readonly build: (context: GameContext) => WerewolfPublicCommand;
  readonly outcome: Readonly<Record<Window, Outcome>>;
}

const STATUS_REFUSED = { refused: STATUS } as const;
const BOTH_STATUS = { sheriffElection: STATUS_REFUSED, ended: STATUS_REFUSED } as const;
const BOTH_HELD = { sheriffElection: 'held', ended: 'held' } as const;
const IN_PROGRESS = {
  sheriffElection: { refused: REASON_GAME_IN_PROGRESS },
  ended: { refused: REASON_GAME_IN_PROGRESS },
} as const;
const SHERIFF = { sheriffElection: 'held', ended: STATUS_REFUSED } as const;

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
    outcome: IN_PROGRESS,
  },
  'room.seat.leave': { seat: 1, build: () => ({ type: 'room.seat.leave' }), outcome: IN_PROGRESS },
  'room.seat.kick': {
    seat: 0,
    build: () => ({ type: 'room.seat.kick', seat: 1 }),
    outcome: IN_PROGRESS,
  },
  'room.seat.clear': { seat: 0, build: () => ({ type: 'room.seat.clear' }), outcome: IN_PROGRESS },
  'room.seat.fillBots': {
    seat: 0,
    build: () => ({ type: 'room.seat.fillBots' }),
    outcome: BOTH_STATUS,
  },
  // A seated player's own name and avatar are not game flow.
  'room.profile.update': {
    seat: 1,
    build: () => ({ type: 'room.profile.update', profile: { displayName: 'Renamed' } }),
    outcome: { sheriffElection: 'allowed', ended: 'allowed' },
  },
  'werewolf.roles.assign': {
    seat: 0,
    build: () => ({ type: 'werewolf.roles.assign' }),
    outcome: BOTH_STATUS,
  },
  // Abort while the election runs, back to the lobby once the game ended: each held in its window.
  'werewolf.game.restart': {
    seat: 0,
    build: (context) => ({
      type: 'werewolf.game.restart',
      gameSequence: sequence(context),
      wasEnded: context.getGameState().status === GameStatus.Ended,
    }),
    outcome: BOTH_HELD,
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
    outcome: { sheriffElection: { refused: 'mvp_selection_invalid' }, ended: 'held' },
  },
  'werewolf.bots.markAllBotsViewed': {
    seat: 0,
    build: () => ({ type: 'werewolf.bots.markAllBotsViewed' }),
    outcome: BOTH_STATUS,
  },
  // The night is over: the step mechanism refuses an answer to a step that no longer runs.
  'werewolf.step.submit': {
    seat: 4,
    build: (context) => ({
      type: 'werewolf.step.submit',
      gameSequence: sequence(context),
      submission: { stepId: 'wolfKill', serial: 0, actionKey: 'wolfKill' },
    }),
    outcome: {
      sheriffElection: { refused: REASON_STEP_STALE },
      ended: { refused: REASON_STEP_STALE },
    },
  },
  'werewolf.step.ackBots': {
    seat: 0,
    build: (context) => ({
      type: 'werewolf.step.ackBots',
      gameSequence: sequence(context),
      stepId: 'wolfKill',
      serial: 0,
    }),
    outcome: { sheriffElection: { refused: 'no_bot_seats' }, ended: { refused: 'no_bot_seats' } },
  },
  // Every seat viewed before the night began; a repeat confirmation records nothing.
  'werewolf.role.viewed': {
    seat: 1,
    build: (context) => ({ type: 'werewolf.role.viewed', gameSequence: sequence(context) }),
    outcome: { sheriffElection: 'noop', ended: 'noop' },
  },
  'werewolf.config.update': {
    seat: 0,
    build: () => ({ type: 'werewolf.config.update', templateRoles: ROLES }),
    outcome: BOTH_STATUS,
  },
  'werewolf.review.share': {
    seat: 0,
    build: () => ({ type: 'werewolf.review.share', allowedSeats: [1] }),
    outcome: BOTH_HELD,
  },
  'werewolf.lastNightInfo.confirm': {
    seat: 0,
    build: (context) => ({
      type: 'werewolf.lastNightInfo.confirm',
      gameSequence: sequence(context),
    }),
    outcome: BOTH_HELD,
  },
  'werewolf.board.nominate': {
    seat: 1,
    build: () => ({ type: 'werewolf.board.nominate', displayName: 'Board', roles: ROLES }),
    outcome: BOTH_STATUS,
  },
  'werewolf.board.upvote': {
    seat: 1,
    build: () => ({ type: 'werewolf.board.upvote', targetUserId: 'host' }),
    outcome: BOTH_STATUS,
  },
  'werewolf.board.withdraw': {
    seat: 1,
    build: () => ({ type: 'werewolf.board.withdraw' }),
    outcome: BOTH_STATUS,
  },
  'werewolf.game.begin': {
    seat: 0,
    build: () => ({ type: 'werewolf.game.begin' }),
    outcome: BOTH_STATUS,
  },
  'werewolf.sheriff.register': {
    seat: 1,
    build: () => ({ type: 'werewolf.sheriff.register' }),
    outcome: SHERIFF,
  },
  'werewolf.sheriff.cancelRegistration': {
    seat: 1,
    build: () => ({ type: 'werewolf.sheriff.cancelRegistration' }),
    outcome: SHERIFF,
  },
  'werewolf.sheriff.withdraw': {
    seat: 1,
    build: () => ({ type: 'werewolf.sheriff.withdraw' }),
    outcome: SHERIFF,
  },
  'werewolf.sheriff.vote': {
    seat: 1,
    build: () => ({ type: 'werewolf.sheriff.vote', targetSeat: null }),
    outcome: SHERIFF,
  },
  'werewolf.sheriff.advance': {
    seat: 0,
    build: () => ({ type: 'werewolf.sheriff.advance' }),
    outcome: SHERIFF,
  },
  'werewolf.sheriff.endBySelfDestruct': {
    seat: 0,
    build: () => ({ type: 'werewolf.sheriff.endBySelfDestruct' }),
    outcome: SHERIFF,
  },
  'werewolf.audio.ack': {
    seat: 0,
    build: (context) => ({
      type: 'werewolf.audio.ack',
      audioBatchId: context.getGameState().audioBatchId,
    }),
    outcome: { sheriffElection: 'allowed', ended: 'allowed' },
  },
  'werewolf.phase.retrySettle': {
    seat: 0,
    build: () => ({ type: 'werewolf.phase.retrySettle' }),
    outcome: {
      sheriffElection: { refused: 'phase_not_expirable' },
      ended: { refused: 'phase_not_expirable' },
    },
  },
} satisfies Record<WerewolfPublicCommand['type'], Probe>;

/** Plays the night through and stops with the closing narration still playing. */
function inClosingNarration(window: Window): GameContext {
  const context = createGame(ROLES, new Map(ROLES.map((roleId, seat) => [seat, roleId])), {
    isSheriffElectionEnabled: window === 'sheriffElection',
  });
  driveNightToClosingNarration(context, { wolfKill: { actionKey: 'wolfKill', seats: [1] } });
  expect(context.getGameState().status).toBe(
    window === 'sheriffElection' ? GameStatus.Day : GameStatus.Ended,
  );
  return context;
}

function expectOutcome(context: GameContext, probe: Probe, outcome: Outcome): void {
  const revision = context.getRevision();
  const result = context.dispatchAsSeat(probe.seat, probe.build(context));
  if (outcome === 'allowed' || outcome === 'noop') {
    expect(result.kind).toBe('committed');
    if (result.kind === 'committed') expect(result.outcome.kind).not.toBe('domainRejected');
    expect(context.getRevision()).toBe(outcome === 'noop' ? revision : revision + 1);
    return;
  }
  expect(result).toMatchObject({
    kind: 'rejected',
    reason: outcome === 'held' ? HELD : outcome.refused,
  });
}

describe('Werewolf closing narration hold', () => {
  for (const window of ['sheriffElection', 'ended'] as const) {
    it.each(Object.entries(PROBES))(
      `%s during the closing narration (${window})`,
      (_type, probe) => {
        expectOutcome(inClosingNarration(window), probe, probe.outcome[window]);
      },
    );
  }

  it('publishes the night and shares the review once the narration has played', () => {
    for (const window of ['sheriffElection', 'ended'] as const) {
      const context = inClosingNarration(window);
      context.acknowledgePendingAudioOrThrow('closing narration played');
      for (const type of ['werewolf.lastNightInfo.confirm', 'werewolf.review.share'] as const) {
        expectOutcome(context, PROBES[type], 'allowed');
      }
    }
  });

  it('records the MVP once the narration has played', () => {
    const context = inClosingNarration('ended');
    context.acknowledgePendingAudioOrThrow('closing narration played');
    expectOutcome(context, PROBES['werewolf.mvp.select'], 'allowed');
  });
});
