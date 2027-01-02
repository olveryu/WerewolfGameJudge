/**
 * createDrawbluffStageHud and the seat hand-in badges, built from real engine states: the progress
 * chip, the roster counted without the artist and the stage and settlement timers.
 */

import {
  drawbluffStageLimit,
  type DrawbluffState,
  projectDrawbluffStateForUser,
} from '@game-judge/game-engine/games/drawbluff/public';

import { groupRoomStageRoster } from '@/features/room/model/RoomStage';
import {
  buildDrawbluffTestLobby,
  driveDrawbluffTestCommand,
  playDrawbluffTestGameToStage,
  startDrawbluffTestGame,
} from '@/test-utils/drawbluffState';

import { createDrawbluffSeatDataSource } from '../drawbluffRoomAdapter';
import { createDrawbluffStageHud } from '../drawbluffStageHud';

function view(state: DrawbluffState) {
  return projectDrawbluffStateForUser(state, 'host');
}

function build(state: DrawbluffState) {
  const projected = view(state);
  if (projected.match === null) throw new Error('fixture has no match');
  const seats = createDrawbluffSeatDataSource({
    state: projected,
    revision: 1,
    userId: 'host',
    controlledSeat: null,
  });
  return {
    hud: createDrawbluffStageHud({
      match: projected.match,
      seats,
      remainingSeconds: null,
      stageLimitSeconds: drawbluffStageLimit(projected.config, projected.match.stage),
    }),
    seats,
    projected,
  };
}

const playing = startDrawbluffTestGame(buildDrawbluffTestLobby());

it('reads the round while words are chosen and counts every seat', () => {
  const { hud, seats } = build(playDrawbluffTestGameToStage(playing, 'wordSelect'));
  expect(hud.timer).toBeNull();
  expect(hud.chips.map((chip) => chip.label)).toEqual(['第 1 轮']);
  expect(hud.roster).toMatchObject({
    chipLabel: '已选 0/4',
    sections: {
      kind: 'progress',
      groupTitles: { acting: '画手', pending: '还没选', done: '已选' },
      actingSeat: null,
    },
    pendingLabel: '选题中',
  });
  expect(seats.getSeat(0).statusBadge).toEqual({ label: '选题中', tone: 'muted' });
});

it('reads the picture while guessing and leaves the artist out of the count and the badges', () => {
  const { hud, seats, projected } = build(playDrawbluffTestGameToStage(playing, 'writing'));
  const match = projected.match;
  if (match === null || match.currentPicture === null) throw new Error('fixture has no picture');
  const artist = match.currentPicture.artistSeat;
  expect(hud.chips.map((chip) => chip.label)).toEqual([`第 1/${match.pictureCount} 幅`]);
  expect(hud.roster).toMatchObject({
    chipLabel: '已准备 0/3',
    sections: { kind: 'progress', actingSeat: artist },
  });
  expect(seats.getSeat(artist).statusBadge).toBeNull();
  const groups = groupRoomStageRoster(seats, { actingSeat: artist, pendingLabel: '编答案中' });
  expect(groups.acting.map((entry) => [entry.seat, entry.status])).toEqual([[artist, null]]);
  expect(groups.pending.every((entry) => entry.status?.label === '编答案中')).toBe(true);
});

it('uses the public reveal countdown during voting even when the viewer is not a voter', () => {
  const timed = startDrawbluffTestGame(buildDrawbluffTestLobby({ stageLimitSeconds: 60 }));
  let state = playDrawbluffTestGameToStage(timed, 'voting');
  const before = build(state);
  if (!before.projected.match) throw new Error('Missing ballot');
  const voting = createDrawbluffStageHud({
    match: before.projected.match,
    seats: before.seats,
    remainingSeconds: 31,
    stageLimitSeconds: state.config.votingLimitSeconds,
  });
  expect(voting.timer).toMatchObject({ remainingSeconds: 31, totalSeconds: 60 });
  expect(voting.roster).toMatchObject({ chipLabel: '已投 0/3', settlementSeconds: null });
  const truth = state.match?.choices.find((choice) => !choice.authorSeats.length);
  if (!truth) throw new Error('Missing truth');
  for (const seat of [1, 2, 3])
    state = driveDrawbluffTestCommand(
      state,
      {
        type: 'drawbluff.vote.submit',
        round: 1,
        pictureIndex: 0,
        gameSequence: state.gameSequence,
        optionId: truth.id,
      },
      seat === 1 ? 'u1' : 'host',
      seat === 1 ? null : seat,
    );
  const projected = projectDrawbluffStateForUser(state, 'spectator');
  if (!projected.match) throw new Error('Missing vote');
  const seats = createDrawbluffSeatDataSource({
    state: projected,
    revision: 1,
    userId: 'spectator',
    controlledSeat: null,
  });
  const hud = createDrawbluffStageHud({
    match: projected.match,
    seats,
    remainingSeconds: 3,
    stageLimitSeconds: state.config.votingLimitSeconds,
  });
  expect(hud.timer).toBeNull();
  expect(hud.roster).toMatchObject({ settlementSeconds: 3, settlementVerb: '揭晓' });
});

it('names the roster without a hand-in count at the reveal', () => {
  const { hud, seats } = build(playDrawbluffTestGameToStage(playing, 'reveal'));
  expect(hud.roster).toMatchObject({ chipLabel: '名单 4 人', pendingLabel: '等待' });
  expect(seats.getSeat(0).statusBadge).toBeNull();
});
