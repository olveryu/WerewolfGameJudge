import { secrethitlerActionId } from '../commands/actionId';
import { SECRETHITLER_STATE_CODEC, SECRETHITLER_VIEW_CODEC } from '../state/codec';
import type { SecrethitlerState } from '../state/types';
import { projectSecrethitlerStateForUser } from '../state/view';
import { confirmResult, eligibleChancellors, enterElection, game } from './secrethitlerDriver';

function read(state: SecrethitlerState, userId: string) {
  const view = projectSecrethitlerStateForUser(state, userId);
  const wire = JSON.stringify(view);
  expect(JSON.stringify(projectSecrethitlerStateForUser(state, userId))).toBe(wire);
  const parsed = SECRETHITLER_VIEW_CODEC.parse(JSON.parse(wire));
  expect(parsed).toEqual(view);
  return parsed;
}

it('keeps authority, private panels and unrevealed identities out of other users’ snapshots', () => {
  const current = game(5);
  current.send({ type: 'secrethitler.roles.assign' });
  const { state } = current.session;
  const host = read(state, 'host');
  const spectator = read(state, 'spectator');
  expect(host.model.myIdentity).toBe(state.identities[0]);
  expect(spectator.model).toMatchObject({ mySeat: null, myIdentity: null });
  expect(host.controlled).toEqual([]);
  expect(host.model.seats.every(({ identity }) => identity === null)).toBe(true);
  expect(() => SECRETHITLER_STATE_CODEC.parse(host)).toThrow();
  for (const malformed of [
    state,
    { ...host, policyDeck: [] },
    { ...host, phase: { ...host.phase, hand: [] } },
    { ...host, model: { ...host.model, myHand: ['fascist', 'liberal'] } },
    { ...spectator, model: host.model },
    { ...spectator, controlled: [host.model] },
  ])
    expect(() => SECRETHITLER_VIEW_CODEC.parse(malformed)).toThrow();
});

it.each(['public', 'secret'] as const)(
  'keeps %s ballots private until their allowed disclosure',
  (voteMode) => {
    const current = game(5, 5, 'votes', true, voteMode);
    enterElection(current);
    const { session, seatUser, send } = current;
    const election = session.state.phase;
    if (election.kind !== 'election') throw new Error('Expected election');
    const [chancellorSeatId] = eligibleChancellors(session.state, election.presidentSeat);
    if (chancellorSeatId === undefined) throw new Error('Expected eligible nominee');
    for (const type of [
      'secrethitler.government.preselect',
      'secrethitler.government.nominate',
    ] as const) {
      send(
        { type, chancellorSeatId, actionId: secrethitlerActionId(session.state) },
        seatUser(election.presidentSeat),
      );
    }
    const actionId = read(session.state, 'host').actionId;
    for (const seat of session.state.livingSeats) {
      send(
        { type: 'secrethitler.government.castVote', actionId, vote: seat === 1 ? 'ja' : 'nein' },
        seatUser(seat),
      );
    }
    const voting = session.state.phase;
    if (voting.kind !== 'voting' || voting.deadlineAt === null)
      throw new Error('Expected countdown');
    expect(read(session.state, 'u1').model.myVote).toBe('ja');
    const host = read(session.state, 'host');
    expect(host.model.myVote).toBe('nein');
    expect(host.actionId).toBe(actionId);
    expect(JSON.stringify(host)).not.toContain('"ja"');
    session.setNow(voting.deadlineAt);
    session.sendAs({ type: 'secrethitler.phase.settleExpired' }, session.systemContext('votes'));
    const result = read(session.state, 'spectator');
    expect(result.phase).not.toHaveProperty('previous');
    expect(result.model.publicVoteResult).toMatchObject({ yesCount: 1, noCount: 4, passed: false });
    expect(result.model.publicVoteResult?.votes === null).toBe(voteMode === 'secret');
    confirmResult(current);
    const next = read(session.state, 'host');
    const government = next.model.history.governments[0];
    expect(government?.votes === null).toBe(voteMode === 'secret');
    expect(government?.voteCounts).toEqual({ ja: 1, nein: 4 });
    if (voteMode === 'secret') {
      const history = { ...next.model.history, governments: [{ ...government, votes: [] }] };
      expect(() =>
        SECRETHITLER_VIEW_CODEC.parse({ ...next, model: { ...next.model, history } }),
      ).toThrow();
    }
  },
);
