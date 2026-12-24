import { AVALON_STATE_CODEC, AVALON_VIEW_CODEC } from '../state/codec';
import type { AvalonState } from '../state/types';
import { projectAvalonStateForUser } from '../state/view';
import { game } from './avalonGameDriver';
import { viewNight } from './avalonNightDriver';

function read(state: AvalonState, userId: string) {
  const view = projectAvalonStateForUser(state, userId);
  return AVALON_VIEW_CODEC.parse(JSON.parse(JSON.stringify(view)));
}

it('keeps the host and spectators out of private night confirmations and rejects mixed snapshots', () => {
  const table = game({ numberOfPlayers: 5 });
  table.startGame();
  const first = table.seatOfRole('assassin');
  const second = table.seatOfRole('morgana');
  table.send(viewNight(table.state), table.seatUser(first));
  const actor = read(table.state, table.seatUser(second));
  expect(actor.step).toMatchObject({ serial: 0, isActor: true });
  expect(actor.nightConfirmedSeats).toEqual([first]);
  for (const id of ['host', 'watcher', table.seatUser(table.seatOfRole('merlin'))]) {
    const view = read(table.state, id);
    expect(view).not.toHaveProperty('roles');
    expect(view).not.toHaveProperty('nightInfo');
    expect(view.seats.every(({ role }) => role === null)).toBe(true);
    expect(view.myRole).toBe(id === 'watcher' ? null : table.state.roles[view.mySeat ?? 0]);
    if (id !== 'host' || !table.evilSeats().includes(0)) {
      expect(view).toMatchObject({ step: null, evilPeers: null, nightConfirmedSeats: [] });
      expect(() => AVALON_VIEW_CODEC.parse({ ...view, step: actor.step })).toThrow();
    }
  }
  expect(() => AVALON_VIEW_CODEC.parse(table.state)).toThrow();
  expect(() => AVALON_STATE_CODEC.parse(actor)).toThrow();
  expect(() => AVALON_VIEW_CODEC.parse({ ...actor, roles: table.state.roles })).toThrow();
  expect(() =>
    AVALON_VIEW_CODEC.parse({ ...actor, step: { ...actor.step, records: {} } }),
  ).toThrow();
});

it.each(['public', 'secret'] as const)(
  'keeps votes and quest plays private until the allowed %s reveal',
  (voteMode) => {
    const table = game({ numberOfPlayers: 5, voteMode });
    table.startGame();
    table.passNight();
    const assassin = table.seatOfRole('assassin');
    const merlin = table.seatOfRole('merlin');
    const voter = table.seatUser(assassin);
    const other = table.seatUser(merlin);
    table.proposeTeam([assassin, merlin]);
    const { actionId } = read(table.state, voter);
    table.send({ type: 'avalon.team.vote', actionId, vote: 'reject' }, voter);
    expect(read(table.state, voter)).toMatchObject({ actionId, myBallot: 'reject' });
    const pending = read(table.state, other);
    expect(pending).toMatchObject({ actionId, myBallot: null, ballots: null });
    expect(pending.roundHistory[0]?.currentProposal?.myBallot).toBeNull();
    table.voteAll('approve');
    table.settleVote();
    table.playAll({ [assassin]: 'fail' });
    expect(read(table.state, voter).myPlay).toBe('fail');
    expect(read(table.state, other)).toMatchObject({ myPlay: null, pendingPlaySeats: [merlin] });
    expect(read(table.state, 'watcher')).not.toHaveProperty('plays');
    table.playAll({ [merlin]: 'success' });
    table.settleQuest();
    table.earlyStrike(merlin);
    const ended = read(table.state, 'watcher');
    expect(ended.seats.map(({ role }) => role)).toEqual(Object.values(table.state.roles));
    const revealed = voteMode === 'public' ? table.state.questHistory[0]?.ballots : null;
    expect(ended.questHistory[0]?.ballots).toEqual(revealed);
    expect(ended.roundHistory[0]?.proposals[0]?.ballots).toEqual(revealed);
    if (voteMode === 'secret') {
      expect(() =>
        AVALON_VIEW_CODEC.parse({ ...ended, questHistory: table.state.questHistory }),
      ).toThrow();
    }
  },
);

it('restores the current nomination only and never invents ballots for automatic approval', () => {
  const table = game({ numberOfPlayers: 5, vetoLimit: 3 });
  table.startGame();
  table.passNight();
  for (let attempt = 0; attempt < 2; attempt++) {
    const { actionId } = read(table.state, table.leaderUser());
    table.send({ type: 'avalon.team.preselect', actionId, seats: [0, 1] }, table.leaderUser());
    expect(read(table.state, table.leaderUser())).toMatchObject({
      actionId,
      preselectedSeats: [0, 1],
    });
    table.send({ type: 'avalon.team.propose', actionId, seats: [2, 3] }, table.leaderUser());
    table.voteAll('reject');
    table.settleVote();
    const next = read(table.state, table.leaderUser());
    expect(next.actionId).not.toBe(actionId);
    expect(() => AVALON_VIEW_CODEC.parse({ ...next, actionId })).toThrow();
    expect(next.preselectedSeats).toEqual([]);
    expect(next.roundHistory[0]?.proposals.at(-1)?.teamSeats).toEqual([2, 3]);
  }
  table.proposeTeam([3, 4]);
  const automatic = read(table.state, 'watcher');
  expect(automatic.roundHistory[0]?.proposals).toHaveLength(3);
  expect(automatic.roundHistory[0]?.proposals.at(-1)).toMatchObject({
    automatic: true,
    ballots: null,
  });
  expect(automatic.ballots).toBeNull();
});
