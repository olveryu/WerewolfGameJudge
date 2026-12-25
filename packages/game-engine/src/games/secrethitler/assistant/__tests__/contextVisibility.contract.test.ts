/**
 * Contract: the Secret Hitler assistant context carries exactly what the rules let the viewer
 * know. Expectations are derived here from the dealt identities and the written rules, never from
 * the engine's own visibility code, so a leak in the engine or the context builder fails this test.
 *
 * Rules (each cited at the engine source that implements it):
 * - At night, fascists know every other fascist and Hitler; Hitler knows them only at 5–6 players;
 *   liberals know no one (`domain/rules.ts:111-123`, night only `domain/visibility.ts:210-213`).
 * - The president holds the 3-card hand, the chancellor the 2-card hand, also while answering a
 *   veto (`domain/visibility.ts:120-134`).
 * - A policy peek goes only to its president (`domain/visibility.ts:234-239`).
 * - An investigation result goes only to the investigating president
 *   (`domain/visibility.ts:202-209`).
 */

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
import { secrethitlerActionId } from '../../commands/actionId';
import type { SecrethitlerState } from '../../state/types';
import { SECRETHITLER_PHASES } from '../../state/types';
import { projectSecrethitlerStateForUser } from '../../state/view';
import {
  buildSecrethitlerAssistantContext,
  type SecrethitlerAssistantContext,
  secrethitlerAssistantContextSchema,
} from '../context';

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
  for (const seat of [...current.session.state.livingSeats]) {
    const actor = current.actorForSeat(seat);
    current.send(
      {
        actionId: secrethitlerActionId(current.session.state),
        type: 'secrethitler.government.castVote',
        vote: 'ja',
      },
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

function playedGames(): {
  readonly small: SecrethitlerState[];
  readonly large: SecrethitlerState[];
} {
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
    {
      actionId: secrethitlerActionId(veto.current.session.state),
      type: 'secrethitler.policy.presidentDiscard',
      policy: discard,
    },
    president.userId,
    president.controlledSeat,
  );
  const chancellorPhase = currentPhase(veto.current);
  if (chancellorPhase.kind !== 'legislativeChancellor') throw new Error('Expected chancellor');
  const chancellor = veto.current.actorForSeat(chancellorPhase.chancellorSeat);
  veto.current.send(
    {
      actionId: secrethitlerActionId(veto.current.session.state),
      type: 'secrethitler.policy.chancellorResolve',
      action: 'veto',
    },
    chancellor.userId,
    chancellor.controlledSeat,
  );

  // Setup, night, a recorded government, powers and the fascist win.
  const first = recordedGame(PLAYERS, 'assistant-context');
  enterElection(first.current);
  governByHand(first.current);
  driveToPolicyCount(first.current, 'fascist', 6);
  return { small: veto.states, large: first.states };
}

const games = playedGames();
const states = [...games.small, ...games.large];

type Secrets = Pick<
  SecrethitlerAssistantContext,
  'myIdentity' | 'knownFascists' | 'myHand' | 'policyPreview' | 'myInvestigation'
>;

/** What the rules let `seat` know in `state`, from the dealt identities alone. */
function expectedSecrets(state: SecrethitlerState, seat: number): Secrets {
  const { phase, identities } = state;
  const identity = identities[seat] ?? null;
  const hitlerSeesTeam = state.config.numberOfPlayers <= 6;
  const knows =
    phase.kind === 'night' && (identity === 'fascist' || (identity === 'hitler' && hitlerSeesTeam));
  const knownFascists = knows
    ? Object.entries(identities).flatMap(([other, role]) =>
        Number(other) !== seat && role !== 'liberal'
          ? [{ seat: Number(other), identity: role }]
          : [],
      )
    : [];
  let myHand: Secrets['myHand'] = null;
  if (phase.kind === 'legislativePresident' && phase.presidentSeat === seat)
    myHand = [...phase.hand];
  if (
    (phase.kind === 'legislativeChancellor' || phase.kind === 'vetoResponse') &&
    phase.chancellorSeat === seat
  ) {
    myHand = [...phase.hand];
  }
  const policyPreview =
    phase.kind === 'executive' && phase.power === 'policyPeek' && phase.presidentSeat === seat
      ? [...phase.preview]
      : null;
  let myInvestigation: Secrets['myInvestigation'] = null;
  if (phase.kind === 'investigationResult' && phase.presidentSeat === seat) {
    const target = state.lastInvestigation?.targetSeat;
    const targetRole = target === undefined ? undefined : identities[target];
    if (target === undefined || targetRole === undefined) throw new Error('No investigated seat');
    myInvestigation = {
      targetSeat: target,
      faction: targetRole === 'liberal' ? 'liberal' : 'fascist',
    };
  }
  return { myIdentity: identity, knownFascists, myHand, policyPreview, myInvestigation };
}

function contextOf(state: SecrethitlerState, seat: number | null): SecrethitlerAssistantContext {
  const view = projectSecrethitlerStateForUser(
    state,
    seat === null ? 'spectator' : seat === 0 ? 'host' : `u${seat}`,
  );
  return secrethitlerAssistantContextSchema.parse(buildSecrethitlerAssistantContext(view.model));
}

function hitlerAtNight(played: readonly SecrethitlerState[]) {
  const night = played.find((state) => state.phase.kind === 'night');
  if (night === undefined) throw new Error('The fixture skipped the night');
  const hitler = Object.entries(night.identities).find(([, role]) => role === 'hitler');
  if (hitler === undefined) throw new Error('No Hitler dealt');
  return contextOf(night, Number(hitler[0]));
}

describe('Secret Hitler assistant context visibility', () => {
  it('keeps identities, policy hands, previews and investigation results out of spectator chat', () => {
    for (const state of states) {
      expect(contextOf(state, null)).toMatchObject({
        phase: state.phase.kind,
        mySeat: null,
        myIdentity: null,
        knownFascists: [],
        myHand: null,
        policyPreview: null,
        myInvestigation: null,
      });
    }
  });

  it('the played fixtures reach every phase, a policy peek and an investigation', () => {
    expect(new Set(states.map((state) => state.phase.kind))).toEqual(new Set(SECRETHITLER_PHASES));
    expect(
      states.some(
        (state) => state.phase.kind === 'executive' && state.phase.power === 'policyPeek',
      ),
    ).toBe(true);
    expect(games.small[0]?.config.numberOfPlayers).toBe(5);
    expect(games.large[0]?.config.numberOfPlayers).toBe(PLAYERS);
  });

  it.each(SECRETHITLER_PHASES)('gives each seat exactly the secrets allowed during %s', (phase) => {
    for (const state of states.filter((candidate) => candidate.phase.kind === phase)) {
      for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
        const { myIdentity, knownFascists, myHand, policyPreview, myInvestigation } = contextOf(
          state,
          seat,
        );
        expect({ myIdentity, knownFascists, myHand, policyPreview, myInvestigation }).toEqual(
          expectedSecrets(state, seat),
        );
      }
    }
  });

  it('lets Hitler know his team at 5 players and not at 7', () => {
    expect(hitlerAtNight(games.small).knownFascists).not.toEqual([]);
    expect(hitlerAtNight(games.large).knownFascists).toEqual([]);
  });

  it('uses the configured board size for an assistant in a partially occupied lobby', () => {
    const partial = game(5, 1, 'underfilled-assistant', false);
    const viewModel = projectSecrethitlerStateForUser(partial.session.state, 'host').model;

    expect(viewModel.seats).toHaveLength(1);
    expect(buildSecrethitlerAssistantContext(viewModel).playerCount).toBe(5);
  });
});
