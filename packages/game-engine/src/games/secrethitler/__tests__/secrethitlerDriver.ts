/**
 * Test drivers that play Secret Hitler through authoritative commands (moved from engine.test.ts
 * so the rules tests and the assistant context contract drive the same flows).
 */

import { createEngineSession } from '../../../platform/engine/__tests__/engineSession';
import { isBotSeat } from '../../../platform/room/seating';
import { secrethitlerActionId } from '../commands/actionId';
import type { SecrethitlerCommand } from '../commands/types';
import { SECRETHITLER_NIGHT_VIEW_ACTION_KEY } from '../domain/nightSteps';
import { getSecrethitlerNightParticipants } from '../domain/rules';
import { secrethitlerEngine } from '../engine';
import { parseSecrethitlerState } from '../state/parseState';
import {
  DEFAULT_SECRETHITLER_CONFIG,
  type SecrethitlerConfig,
  type SecrethitlerPhase,
  type SecrethitlerState,
  type SecrethitlerVoteMode,
} from '../state/types';

export type SecrethitlerTestGame = ReturnType<typeof game>;

export function game(
  numberOfPlayers = 5,
  humanCount = numberOfPlayers,
  randomSeed = 'secrethitler-test',
  fillBots = true,
  voteMode: SecrethitlerVoteMode = DEFAULT_SECRETHITLER_CONFIG.voteMode,
) {
  const session = createEngineSession(secrethitlerEngine, {
    config: {
      ...DEFAULT_SECRETHITLER_CONFIG,
      numberOfPlayers,
      voteMode,
    } satisfies SecrethitlerConfig,
    parse: parseSecrethitlerState,
    randomSeed,
  });
  const seatUser = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);
  const actorForSeat = (seat: number) =>
    isBotSeat(session.state.roster, seat)
      ? { userId: 'host', controlledSeat: seat }
      : { userId: seatUser(seat), controlledSeat: null };
  const send = (
    command: SecrethitlerCommand,
    userId = 'host',
    controlledSeat: number | null = null,
  ) => session.send(command, userId, controlledSeat);
  for (let seat = 0; seat < humanCount; seat += 1) {
    send({ type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } }, seatUser(seat));
  }

  if (fillBots && humanCount < numberOfPlayers) send({ type: 'room.seat.fillBots' });
  return { session, send, seatUser, actorForSeat };
}

export function nightViewCommand(
  state: SecrethitlerState,
): Extract<SecrethitlerCommand, { readonly type: 'secrethitler.step.submit' }> {
  if (state.phase.kind !== 'night' || state.phase.steps.current === null)
    throw new Error('Expected the current first-night step');
  return {
    type: 'secrethitler.step.submit',
    gameSequence: state.gameSequence,
    submission: {
      stepId: state.phase.steps.current.stepId,
      serial: state.phase.steps.current.serial,
      actionKey: SECRETHITLER_NIGHT_VIEW_ACTION_KEY,
    },
  };
}

export function currentPhase(current: SecrethitlerTestGame): SecrethitlerPhase {
  return current.session.state.phase;
}

export function assignAndViewAll(current: SecrethitlerTestGame): void {
  current.send({
    type: 'secrethitler.roles.assign',
    gameSequence: current.session.state.gameSequence,
  });
  for (let seat = 0; seat < current.session.state.config.numberOfPlayers; seat += 1) {
    if (isBotSeat(current.session.state.roster, seat)) {
      current.send(
        { type: 'secrethitler.role.viewed', gameSequence: current.session.state.gameSequence },
        'host',
        seat,
      );
    } else {
      current.send(
        { type: 'secrethitler.role.viewed', gameSequence: current.session.state.gameSequence },
        current.seatUser(seat),
      );
    }
  }
}

export function acknowledgeAudio(current: SecrethitlerTestGame): void {
  if (!current.session.state.isAudioPlaying) return;
  current.send({
    type: 'secrethitler.audio.ack',
    audioBatchId: current.session.state.audioBatchId,
  });
}

export function enterElection(current: SecrethitlerTestGame): void {
  assignAndViewAll(current);
  current.send({
    type: 'secrethitler.game.begin',
    gameSequence: current.session.state.gameSequence,
  });
  finishNight(current);
}

/** Narration first: the reveal line plays before anyone may view, then the closing line plays. */
function finishNight(current: SecrethitlerTestGame): void {
  acknowledgeAudio(current);
  for (const seat of getSecrethitlerNightParticipants(current.session.state)) {
    const actor = current.actorForSeat(seat);
    current.send(nightViewCommand(current.session.state), actor.userId, actor.controlledSeat);
  }
  acknowledgeAudio(current);
}

function voteAll(current: SecrethitlerTestGame, vote: 'ja' | 'nein'): void {
  for (const seat of [...current.session.state.livingSeats]) {
    const actor = current.actorForSeat(seat);
    current.send(
      {
        actionId: secrethitlerActionId(current.session.state),
        type: 'secrethitler.government.castVote',
        vote,
      },
      actor.userId,
      actor.controlledSeat,
    );
  }
  settleVoting(current);
}

export function settleVoting(current: SecrethitlerTestGame): void {
  const phase = current.session.state.phase;
  if (phase.kind !== 'voting' || phase.deadlineAt === null)
    throw new Error('Expected armed vote countdown');
  current.session.setNow(phase.deadlineAt);
  current.session.sendAs(
    { type: 'secrethitler.phase.settleExpired' },
    current.session.systemContext('vote-settle'),
  );
  confirmResult(current);
}

export function confirmResult(current: SecrethitlerTestGame): void {
  const phase = current.session.state.phase;
  if (phase.kind !== 'publicResult') throw new Error('Expected public result');
  current.session.setNow(phase.deadlineAt);
  current.session.sendAs(
    { type: 'secrethitler.phase.settleExpired' },
    current.session.systemContext('result-settle'),
  );
}

export function eligibleChancellors(state: SecrethitlerState, president: number): number[] {
  return state.livingSeats.filter(
    (seat) =>
      seat !== president &&
      seat !== state.lastChancellorSeat &&
      (state.livingSeats.length <= 5 || seat !== state.lastPresidentSeat),
  );
}

export function nominateAndVote(
  current: SecrethitlerTestGame,
  vote: 'ja' | 'nein',
  avoidHitler = false,
): void {
  const phase = currentPhase(current);
  if (phase.kind !== 'election') throw new Error('Expected election');
  const candidates = eligibleChancellors(current.session.state, phase.presidentSeat).filter(
    (seat) => !avoidHitler || current.session.state.identities[seat] !== 'hitler',
  );
  const chancellor = candidates[0];
  if (chancellor === undefined) throw new Error('No eligible Secret Hitler chancellor');
  const president = current.actorForSeat(phase.presidentSeat);
  current.send(
    {
      actionId: secrethitlerActionId(current.session.state),
      type: 'secrethitler.government.preselect',
      chancellorSeatId: chancellor,
    },
    president.userId,
    president.controlledSeat,
  );
  current.send(
    {
      actionId: secrethitlerActionId(current.session.state),
      type: 'secrethitler.government.nominate',
      chancellorSeatId: chancellor,
    },
    president.userId,
    president.controlledSeat,
  );
  voteAll(current, vote);
}

export function resolvePower(current: SecrethitlerTestGame): void {
  const phase = currentPhase(current);
  if (phase.kind !== 'executive') return;
  const president = current.actorForSeat(phase.presidentSeat);
  if (phase.power === 'policyPeek') {
    current.send(
      {
        actionId: secrethitlerActionId(current.session.state),
        type: 'secrethitler.action.acknowledgePolicyPeek',
      },
      president.userId,
      president.controlledSeat,
    );
    return;
  }
  if (phase.power === 'specialElection') {
    const target = current.session.state.livingSeats.find((seat) => seat !== phase.presidentSeat);
    if (target === undefined) throw new Error('No special-election target');
    current.send(
      {
        actionId: secrethitlerActionId(current.session.state),
        type: 'secrethitler.action.specialElection',
        targetSeatId: target,
      },
      president.userId,
      president.controlledSeat,
    );
    return;
  }
  if (phase.power === 'investigate') {
    const target = current.session.state.livingSeats.find(
      (seat) =>
        seat !== phase.presidentSeat && !current.session.state.investigatedSeats.includes(seat),
    );
    if (target === undefined) throw new Error('No investigation target');
    current.send(
      {
        actionId: secrethitlerActionId(current.session.state),
        type: 'secrethitler.action.investigate',
        targetSeatId: target,
      },
      president.userId,
      president.controlledSeat,
    );
    current.send(
      {
        actionId: secrethitlerActionId(current.session.state),
        type: 'secrethitler.action.acknowledgeInvestigation',
      },
      president.userId,
      president.controlledSeat,
    );
    return;
  }
  const target = current.session.state.livingSeats.find(
    (seat) => seat !== phase.presidentSeat && current.session.state.identities[seat] !== 'hitler',
  );
  if (target === undefined) throw new Error('No non-Hitler execution target');
  current.send(
    {
      actionId: secrethitlerActionId(current.session.state),
      type: 'secrethitler.action.execute',
      targetSeatId: target,
    },
    president.userId,
    president.controlledSeat,
  );
}

export function enactPolicy(
  current: SecrethitlerTestGame,
  desired: 'liberal' | 'fascist',
  completePower = true,
): void {
  const state = current.session.state;
  if (state.phase.kind !== 'legislativePresident')
    throw new Error('Expected president legislation');
  const president = current.actorForSeat(state.phase.presidentSeat);
  const discard =
    desired === 'fascist'
      ? (state.phase.hand.find((policy) => policy === 'liberal') ?? state.phase.hand[0])
      : (state.phase.hand.find((policy) => policy === 'fascist') ?? state.phase.hand[0]);
  if (discard === undefined) throw new Error('Empty president hand');
  current.send(
    {
      actionId: secrethitlerActionId(current.session.state),
      type: 'secrethitler.policy.presidentDiscard',
      policy: discard,
    },
    president.userId,
    president.controlledSeat,
  );
  const chancellorPhase = current.session.state.phase;
  if (chancellorPhase.kind !== 'legislativeChancellor') throw new Error('Expected chancellor hand');
  const chancellor = current.actorForSeat(chancellorPhase.chancellorSeat);
  const policy =
    chancellorPhase.hand.find((candidate) => candidate === desired) ?? chancellorPhase.hand[0];
  if (policy === undefined) throw new Error('Empty chancellor hand');
  current.send(
    {
      actionId: secrethitlerActionId(current.session.state),
      type: 'secrethitler.policy.chancellorResolve',
      action: 'enact',
      policy,
    },
    chancellor.userId,
    chancellor.controlledSeat,
  );
  confirmResult(current);
  if (completePower) resolvePower(current);
}

export function reachPower(
  current: SecrethitlerTestGame,
  power: 'policyPeek' | 'investigate' | 'specialElection',
) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const phase = currentPhase(current);
    if (phase.kind === 'executive' && phase.power === power) return phase;
    if (phase.kind === 'executive') resolvePower(current);
    else if (phase.kind === 'election') nominateAndVote(current, 'ja', true);
    else if (phase.kind === 'legislativePresident') enactPolicy(current, 'fascist', false);
    else throw new Error(`Ended before ${power}`);
  }
  throw new Error(`Did not reach ${power}`);
}

export function driveToPolicyCount(
  current: SecrethitlerTestGame,
  faction: 'liberal' | 'fascist',
  count: number,
): void {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (
      (faction === 'liberal' && current.session.state.liberalPolicies >= count) ||
      (faction === 'fascist' && current.session.state.fascistPolicies >= count) ||
      current.session.state.phase.kind === 'ended'
    )
      return;
    if (current.session.state.phase.kind !== 'election') throw new Error('Expected next election');
    nominateAndVote(current, 'ja', true);
    const phase = currentPhase(current);
    if (phase.kind !== 'legislativePresident') continue;
    enactPolicy(current, faction);
  }
}
