/**
 * The werewolf review contribution. The report exists from dawn (Day)
 * through the end of the game. The host (once the night's info is read and a
 * seat is granted), unseated spectators, and seats explicitly authorized by the
 * host (`nightReviewAllowedSeats`) may read it.
 * Every reader confirms before opening — the report carries every identity
 * and can sway the sheriff election.
 */

import {
  GameStatus,
  readWerewolfReview,
  type WerewolfView,
} from '@game-judge/game-engine/games/werewolf/public';

import { getRoomProfileTarget } from '@/features/room/model/getRoomProfileTarget';
import { resolveRoomViewerAudience } from '@/features/room/model/RoomViewer';
import type { RoomReviewContribution } from '@/features/room/review/types';

import { toWerewolfReviewDocument } from './toWerewolfReviewDocument';

/** Whether the host has granted the review to at least one seated player. */
export function isWerewolfReviewShared(state: WerewolfView): boolean {
  return (state.nightReviewAllowedSeats ?? []).some((seat) => state.roster[seat] !== undefined);
}

export const werewolfReview: RoomReviewContribution<WerewolfView> = {
  resolve: ({ state, viewer, roomCode }) => {
    if (state.status !== GameStatus.Day && state.status !== GameStatus.Ended) {
      return { kind: 'notEnded' };
    }
    const isGrantedSeat =
      viewer.seat !== null && (state.nightReviewAllowedSeats ?? []).includes(viewer.seat);
    const isEnded = state.status === GameStatus.Ended;
    // The host opens the review in the closing flow's order: the night's info read, then at least
    // one seated reader granted (the review's lock before then, as on main's host sheet).
    if (viewer.isHost && state.lastNightInfoConfirmed !== true) {
      return { kind: 'notPermitted', reason: '请先查看昨夜信息' };
    }
    if (viewer.isHost && !isWerewolfReviewShared(state)) {
      return { kind: 'notPermitted', reason: '请先授权至少一名玩家' };
    }
    const isSpectator = resolveRoomViewerAudience(viewer) === 'spectator';
    const mayRead = viewer.isHost || isSpectator || isGrantedSeat;
    if (!mayRead) {
      return { kind: 'notPermitted', reason: '房主尚未向你开放复盘' };
    }
    return {
      kind: 'available',
      document: toWerewolfReviewDocument({
        isSpectator,
        nameForSeat: (seat) => getRoomProfileTarget(state.roster, seat)?.rosterName ?? null,
        review: readWerewolfReview(state),
        roomCode,
        gameSequence: state.gameSequence,
      }),
      sharing: isSpectator
        ? { isAllowed: false, reason: '观众可查看，但不能保存／分享复盘' }
        : { isAllowed: true },
      confirmation: {
        label: '查看本局复盘',
        body: isEnded
          ? '本局复盘包含全员身份和行动记录，请确认是否继续。'
          : '本局复盘包含全员身份和行动记录，查看后可能影响警长竞选，请确认是否继续。',
      },
    };
  },
};
