/**
 * createDrawbluffStageHud and the seat hand-in badges, built from real engine states: the progress
 * chip, the roster counted without the artist, and no countdown.
 */

import {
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
  return { hud: createDrawbluffStageHud({ match: projected.match, seats }), seats, projected };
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
  expect(hud.chips.map((chip) => chip.label)).toEqual([`画 1/${match.pictureCount}`]);
  expect(hud.roster).toMatchObject({
    chipLabel: '已交 0/3',
    sections: { kind: 'progress', actingSeat: artist },
  });
  expect(seats.getSeat(artist).statusBadge).toBeNull();
  const groups = groupRoomStageRoster(seats, { actingSeat: artist, pendingLabel: '编答案中' });
  expect(groups.acting.map((entry) => [entry.seat, entry.status])).toEqual([[artist, null]]);
  expect(groups.pending.every((entry) => entry.status?.label === '编答案中')).toBe(true);
});

it('names the roster without a hand-in count at the reveal', () => {
  const { hud, seats } = build(playDrawbluffTestGameToStage(playing, 'reveal'));
  expect(hud.roster).toMatchObject({ chipLabel: '名单 4 人', pendingLabel: '等待' });
  expect(seats.getSeat(0).statusBadge).toBeNull();
});

it('counts the artists marked done while drawing, then the drawings uploaded while collecting', () => {
  const drawing = playDrawbluffTestGameToStage(playing, 'drawing');
  const marked = driveDrawbluffTestCommand(drawing, {
    type: 'drawbluff.drawing.ready.set',
    gameSequence: drawing.gameSequence,
    round: 1,
    isReady: true,
  });
  const whileDrawing = build(marked);
  expect(whileDrawing.hud.timer).toBeNull();
  expect(whileDrawing.hud.roster?.chipLabel).toBe('已画好 1/4');
  expect(whileDrawing.seats.getSeat(0).statusBadge).toEqual({ label: '已画好', tone: 'success' });
  expect(whileDrawing.seats.getSeat(1).statusBadge).toEqual({ label: '作画中', tone: 'muted' });

  const collecting = build(playDrawbluffTestGameToStage(playing, 'collecting'));
  expect(collecting.hud.timer).toBeNull();
  expect(collecting.hud.roster?.chipLabel).toBe('已交画 0/4');
  expect(collecting.seats.getSeat(0).statusBadge).toEqual({ label: '交画中', tone: 'muted' });
});
