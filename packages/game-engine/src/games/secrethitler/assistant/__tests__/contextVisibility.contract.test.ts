/**
 * Contract: the Secret Hitler assistant context is a projection of the viewer's own view model,
 * for every reachable phase and every seat. It never carries another seat's identity the view
 * model does not show that viewer (night teammates only for the fascists, the investigation
 * result only for its president).
 */

import { expectContextProjectsViewModel } from '../../../../platform/assistant/__tests__/contextProjection';
import {
  confirmResult,
  currentPhase,
  driveToPolicyCount,
  eligibleChancellors,
  enactPolicy,
  enterElection,
  game,
  nominateAndVote,
  type SecrethitlerTestGame,
} from '../../__tests__/secrethitlerDriver';
import { getSecrethitlerViewModel } from '../../domain/visibility';
import type { SecrethitlerState } from '../../state/types';
import { SECRETHITLER_PHASES } from '../../state/types';
import { buildSecrethitlerAssistantContext, secrethitlerAssistantContextSchema } from '../context';

const PLAYERS = 7;

/** Records the state after every command the drivers send. */
function recordedGame(
  players: number,
  seed: string,
): { current: SecrethitlerTestGame; states: SecrethitlerState[] } {
  const current = game(players, players, seed);
  const states: SecrethitlerState[] = [current.session.state];
  const { session } = current;
  const { send, sendAs } = session;
  session.send = (...args) => {
    const next = send(...args);
    states.push(next);
    return next;
  };
  session.sendAs = (...args) => {
    const next = sendAs(...args);
    states.push(next);
    return next;
  };
  return { current, states };
}

/** Plays one government by hand so the voting state is reached (the driver settles at once). */
function governByHand(current: SecrethitlerTestGame): void {
  const phase = currentPhase(current);
  if (phase.kind !== 'election') throw new Error('Expected election');
  const { state } = current.session;
  const chancellor = eligibleChancellors(state, phase.presidentSeat).find(
    (seat) => state.identities[seat] !== 'hitler',
  );
  if (chancellor === undefined) throw new Error('No chancellor');
  const president = current.actorForSeat(phase.presidentSeat);
  current.send(
    { type: 'secrethitler.government.preselect', chancellorSeatId: chancellor },
    president.userId,
    president.controlledSeat,
  );
  current.send(
    { type: 'secrethitler.government.nominate', chancellorSeatId: chancellor },
    president.userId,
    president.controlledSeat,
  );
  for (const seat of [...current.session.state.livingSeats]) {
    const actor = current.actorForSeat(seat);
    current.send(
      { type: 'secrethitler.government.castVote', vote: 'ja' },
      actor.userId,
      actor.controlledSeat,
    );
  }
  const voting = currentPhase(current);
  if (voting.kind !== 'voting' || voting.deadlineAt === null) throw new Error('Expected votes');
  current.session.setNow(voting.deadlineAt);
  current.session.sendAs(
    { type: 'secrethitler.phase.settleExpired' },
    current.session.systemContext('vote-settle'),
  );
  confirmResult(current);
  enactPolicy(current, 'fascist');
}

function playedStates(): SecrethitlerState[] {
  const states: SecrethitlerState[] = [];

  // Veto: five fascist policies unlock it, then the chancellor asks the president.
  const veto = recordedGame(5, 'veto-seed');
  enterElection(veto.current);
  driveToPolicyCount(veto.current, 'fascist', 5);
  if (veto.current.session.state.fascistPolicies !== 5)
    throw new Error('Expected five fascist policies');
  nominateAndVote(veto.current, 'ja', true);
  const hand = currentPhase(veto.current);
  if (hand.kind !== 'legislativePresident') throw new Error('Expected the president hand');
  const president = veto.current.actorForSeat(hand.presidentSeat);
  const discard = hand.hand[0];
  if (discard === undefined) throw new Error('Missing policy');
  veto.current.send(
    { type: 'secrethitler.policy.presidentDiscard', policy: discard },
    president.userId,
    president.controlledSeat,
  );
  const chancellorPhase = currentPhase(veto.current);
  if (chancellorPhase.kind !== 'legislativeChancellor') throw new Error('Expected chancellor');
  const chancellor = veto.current.actorForSeat(chancellorPhase.chancellorSeat);
  veto.current.send(
    { type: 'secrethitler.policy.chancellorResolve', action: 'veto' },
    chancellor.userId,
    chancellor.controlledSeat,
  );
  states.push(...veto.states);

  // Setup, night, a recorded government, powers and the fascist win.
  const first = recordedGame(PLAYERS, 'assistant-context');
  enterElection(first.current);
  governByHand(first.current);
  driveToPolicyCount(first.current, 'fascist', 6);
  states.push(...first.states);

  return states;
}

const states = playedStates();

describe('Secret Hitler assistant context visibility', () => {
  it('the played fixtures reach every phase', () => {
    expect(new Set(states.map((state) => state.phase.kind))).toEqual(new Set(SECRETHITLER_PHASES));
  });

  it('projects only the viewer’s own view model, for every phase and seat', () => {
    for (const state of states) {
      for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
        const viewModel = getSecrethitlerViewModel(state, seat);
        const context = secrethitlerAssistantContextSchema.parse(
          buildSecrethitlerAssistantContext(viewModel),
        );
        expectContextProjectsViewModel(context, viewModel, {
          derived: [state.config.numberOfPlayers],
        });
        for (const known of context.knownFascists) {
          expect(viewModel.knownFascists).toContainEqual(expect.objectContaining(known));
        }
      }
    }
  });
});
