import { avalonActionId } from '../commands/actionId';
import { game } from './avalonGameDriver';

it.each(['next', 'restart'])('isolates Avalon ballots: %s', (path) => {
  const g = game({ numberOfPlayers: 5 });
  g.startGame();
  g.passNight();
  g.proposeTeam([0, 1]);
  const old = Object.freeze({
    actionId: avalonActionId(g.state),
    type: 'avalon.team.vote',
    vote: 'approve',
  } as const);
  if (path === 'restart') {
    g.send({ type: 'avalon.game.restart', gameSequence: g.state.gameSequence, wasEnded: false });
    g.startGame();
    g.passNight();
  } else {
    g.voteAll('reject');
    g.settleVote();
  }
  g.proposeTeam([1, 2]);
  const current = { ...old, actionId: avalonActionId(g.state) };
  expect(g.session.decide(old, 'host')).toEqual({ kind: 'reject', reason: 'avalon_phase_invalid' });
  g.send(current, 'u1');
  expect(g.session.decide(current, 'host')).toMatchObject({
    kind: 'commit',
    events: [{ type: 'avalon.team.vote.cast', seat: 0, vote: 'approve' }],
    effects: [],
  });
  g.send(current);
  g.send({ ...current, vote: 'reject' });
  expect(g.phase()).toMatchObject({ ballots: { 0: 'reject', 1: 'approve' } });
});

it('rejects a delayed success card on a later quest with the same player', () => {
  const g = game({ numberOfPlayers: 5 });
  g.startGame();
  g.passNight();
  g.proposeTeam([0, 1]);
  g.voteAll('approve');
  g.settleVote();
  const old = Object.freeze({
    type: 'avalon.quest.play',
    actionId: avalonActionId(g.state),
    play: 'success',
  } as const);
  g.playAll({ 0: 'success', 1: 'success' });
  g.settleQuest();
  g.proposeTeam([0, 1, 2]);
  g.voteAll('approve');
  g.settleVote();
  g.expectReject(old, 'avalon_phase_invalid');
  g.send({ ...old, actionId: avalonActionId(g.state) });
  expect(g.phase()).toMatchObject({ plays: { 0: 'success' } });
});
