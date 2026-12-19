import { secrethitlerActionId } from '../commands/actionId';
import { SECRETHITLER_REASONS } from '../domain/decision';
import { eligibleChancellors, enterElection, game, settleVoting } from './secrethitlerDriver';

it.each(['next', 'restart'])('isolates Secret Hitler ballots: %s', (path) => {
  const g = game();
  enterElection(g);
  function nominate() {
    const { phase } = g.session.state;
    if (phase.kind !== 'election') throw new Error('Expected election');
    const chancellorSeatId = eligibleChancellors(g.session.state, phase.presidentSeat)[0]!;
    g.send(
      {
        actionId: secrethitlerActionId(g.session.state),
        type: 'secrethitler.government.preselect',
        chancellorSeatId,
      },
      g.seatUser(phase.presidentSeat),
    );
    g.send(
      {
        actionId: secrethitlerActionId(g.session.state),
        type: 'secrethitler.government.nominate',
        chancellorSeatId,
      },
      g.seatUser(phase.presidentSeat),
    );
  }
  nominate();
  const old = Object.freeze({
    actionId: secrethitlerActionId(g.session.state),
    type: 'secrethitler.government.castVote',
    vote: 'ja',
  } as const);
  if (path === 'restart') {
    g.send({
      type: 'secrethitler.game.restart',
      gameSequence: g.session.state.gameSequence,
      wasEnded: false,
    });
    enterElection(g);
  } else {
    for (const seat of g.session.state.livingSeats)
      g.send(
        {
          actionId: secrethitlerActionId(g.session.state),
          type: 'secrethitler.government.castVote',
          vote: 'nein',
        },
        g.seatUser(seat),
      );
    settleVoting(g);
  }
  nominate();
  const current = { ...old, actionId: secrethitlerActionId(g.session.state) };
  expect(g.session.decide(old, 'host')).toEqual({
    kind: 'reject',
    reason: SECRETHITLER_REASONS.phase,
  });
  g.send(current, 'u1');
  expect(g.session.decide(current, 'host')).toMatchObject({
    kind: 'commit',
    events: [
      { type: 'secrethitler.gameplay.updated', patch: { phase: { votes: { 0: 'ja', 1: 'ja' } } } },
    ],
    effects: [],
  });
  g.send(current);
  g.send({ ...current, vote: 'nein' });
  expect(g.session.state.phase).toMatchObject({ votes: { 0: 'nein', 1: 'ja' } });
});
