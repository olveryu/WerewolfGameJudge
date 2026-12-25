/**
 * werewolfReview tests — the host (once the night info is read and a seat is
 * granted), unseated spectators, and explicitly authorized seats may read it during Day and after the game ends. Spectators
 * may not share it. Every reader confirms first, and a Day confirmation warns
 * that the report can sway the sheriff election.
 */
import {
  type GameState,
  GameStatus,
  getWerewolfNightReview,
} from '@game-judge/game-engine/games/werewolf/public';
import { projectWerewolfStateForUser } from '@game-judge/game-engine/games/werewolf/public';

import type { RoomViewer } from '@/features/room/model/RoomViewer';
import type { RoomReviewDocument } from '@/features/room/review/types';
import { makeSettledNightState } from '@/test-utils/werewolfNightReview';
import { werewolfSeatView } from '@/test-utils/werewolfState';

import { toWerewolfReviewDocument } from '../toWerewolfReviewDocument';
import { werewolfReview } from '../werewolfReview';

const ROOM_CODE = '1234';
const HOST: RoomViewer = { userId: 'host-1', isHost: true, seat: 0 };
const SPECTATOR: RoomViewer = { userId: 'spectator-1', isHost: false, seat: null };
const NOT_PERMITTED = { kind: 'notPermitted', reason: '房主尚未向你开放复盘' };
const DAY_CONFIRMATION = {
  label: '查看本局复盘',
  body: '本局复盘包含全员身份和行动记录，查看后可能影响警长竞选，请确认是否继续。',
};
const ENDED_CONFIRMATION = {
  label: '查看本局复盘',
  body: '本局复盘包含全员身份和行动记录，请确认是否继续。',
};

function seatedViewer(seat: number): RoomViewer {
  return { userId: `uid-${seat}`, isHost: false, seat };
}

function resolveFor(state: GameState, viewer: RoomViewer) {
  return werewolfReview.resolve({
    state: viewer.isHost
      ? projectWerewolfStateForUser(state, state.hostUserId)
      : werewolfSeatView(state, viewer.seat),
    viewer,
    roomCode: ROOM_CODE,
  });
}

/** The document the contribution hands over: the builder over the engine's review. */
function documentFor(state: GameState): RoomReviewDocument {
  return toWerewolfReviewDocument({
    nameForSeat: (seat) => getRoomProfileTarget(state.roster, seat)?.rosterName ?? null,
    review: getWerewolfNightReview(state),
    roomCode: ROOM_CODE,
    gameSequence: state.gameSequence,
  });
}

describe('werewolfReview', () => {
  it.each([
    GameStatus.Unseated,
    GameStatus.Seated,
    GameStatus.Assigned,
    GameStatus.Ready,
    GameStatus.Ongoing,
  ])('is notEnded before Day (%s), for every viewer', (status) => {
    const state = makeSettledNightState({ status, nightReviewAllowedSeats: [1] });

    for (const viewer of [HOST, SPECTATOR, seatedViewer(1), seatedViewer(2)]) {
      expect(resolveFor(state, viewer)).toEqual({ kind: 'notEnded' });
    }
  });

  it('locks the host review until the night info is read, then until a seat is granted', () => {
    expect(resolveFor(makeSettledNightState({ nightReviewAllowedSeats: [1] }), HOST)).toEqual({
      kind: 'notPermitted',
      reason: '请先查看昨夜信息',
    });
    expect(resolveFor(makeSettledNightState({ lastNightInfoConfirmed: true }), HOST)).toEqual({
      kind: 'notPermitted',
      reason: '请先授权至少一名玩家',
    });
    // A grant only counts for a seat someone sits in.
    expect(
      resolveFor(
        makeSettledNightState({ lastNightInfoConfirmed: true, nightReviewAllowedSeats: [99] }),
        HOST,
      ),
    ).toEqual({ kind: 'notPermitted', reason: '请先授权至少一名玩家' });
  });

  it('is available to the host once read and shared, who may share it', () => {
    const state = makeSettledNightState({
      lastNightInfoConfirmed: true,
      nightReviewAllowedSeats: [1],
    });

    expect(resolveFor(state, HOST)).toEqual({
      kind: 'available',
      document: documentFor(state),
      sharing: { isAllowed: true },
      confirmation: DAY_CONFIRMATION,
    });
  });

  it('allows an unseated spectator to read during Day but not share', () => {
    const state = makeSettledNightState({ nightReviewAllowedSeats: [1] });

    const spectator = resolveFor(state, SPECTATOR);
    expect(spectator).toMatchObject({
      kind: 'available',
      document: { nightReport: { layout: 'spectator' } },
      sharing: { isAllowed: false, reason: '观众可查看，但不能保存／分享复盘' },
      confirmation: DAY_CONFIRMATION,
    });
    if (spectator.kind !== 'available') throw new Error('Expected a readable spectator report');
    const night = spectator.document.pages[0]?.blocks.find((block) => block.kind === 'timeline');
    expect(night?.steps.map((step) => step.title)).toEqual([
      '守卫',
      '狼人 · 袭击',
      '女巫 · 解药',
      '女巫 · 毒药',
      '预言家 · 查验',
      '天亮 · 结算',
    ]);
    expect(
      night?.steps[2]?.lines[0]?.map((part) => (part.kind === 'text' ? part.text : '')).join(''),
    ).toBe('3号女巫未用解药。');
  });

  it('is available to a seat the host granted, which may share it', () => {
    const state = makeSettledNightState({ nightReviewAllowedSeats: [1, 2] });

    expect(resolveFor(state, seatedViewer(2))).toEqual({
      kind: 'available',
      document: documentFor(state),
      sharing: { isAllowed: true },
      confirmation: DAY_CONFIRMATION,
    });
  });

  it('is notPermitted for a seated player the host has not granted during Day', () => {
    expect(resolveFor(makeSettledNightState(), seatedViewer(1))).toEqual(NOT_PERMITTED);
    expect(
      resolveFor(makeSettledNightState({ nightReviewAllowedSeats: [] }), seatedViewer(1)),
    ).toEqual(NOT_PERMITTED);
    expect(
      resolveFor(makeSettledNightState({ nightReviewAllowedSeats: [2] }), seatedViewer(1)),
    ).toEqual(NOT_PERMITTED);
  });

  it('requires host authorization for seated players even after the game has ended', () => {
    const state = makeSettledNightState({
      status: GameStatus.Ended,
      nightReviewAllowedSeats: [],
    });

    expect(resolveFor(state, seatedViewer(1))).toEqual(NOT_PERMITTED);
    expect(resolveFor(state, SPECTATOR)).toMatchObject({
      kind: 'available',
      sharing: { isAllowed: false },
      confirmation: ENDED_CONFIRMATION,
    });
  });

  it('allows an authorized seat to read and share after the game has ended', () => {
    const state = makeSettledNightState({
      status: GameStatus.Ended,
      nightReviewAllowedSeats: [1],
    });

    expect(resolveFor(state, seatedViewer(1))).toEqual({
      kind: 'available',
      document: documentFor(state),
      sharing: { isAllowed: true },
      confirmation: ENDED_CONFIRMATION,
    });
  });

  it('confirms first, warning about the sheriff election only during Day', () => {
    const opened = { lastNightInfoConfirmed: true, nightReviewAllowedSeats: [1] };
    const endedState = makeSettledNightState({ status: GameStatus.Ended, ...opened });
    const day = resolveFor(makeSettledNightState(opened), HOST);
    const ended = resolveFor(endedState, HOST);
    if (day.kind !== 'available' || ended.kind !== 'available') {
      throw new Error('expected the review to be available during Day and once ended');
    }

    expect(day.confirmation).toEqual(DAY_CONFIRMATION);
    expect(ended.confirmation).toEqual(ENDED_CONFIRMATION);
    expect(day.confirmation).not.toEqual(ended.confirmation);
    expect(day.confirmation?.body).toContain('警长竞选');
    expect(ended.confirmation?.body).not.toContain('警长竞选');
    expect(ended.document).toEqual(documentFor(endedState));
  });

  it('resolves purely: the same input yields an equal result and leaves the state as it was', () => {
    const state = makeSettledNightState({ nightReviewAllowedSeats: [1] });
    const before: unknown = JSON.parse(JSON.stringify(state));

    for (const viewer of [HOST, SPECTATOR, seatedViewer(1), seatedViewer(2)]) {
      expect(resolveFor(state, viewer)).toEqual(resolveFor(state, viewer));
    }
    expect(state).toEqual(before);
  });
});
import { getRoomProfileTarget } from '@/features/room/model/getRoomProfileTarget';
