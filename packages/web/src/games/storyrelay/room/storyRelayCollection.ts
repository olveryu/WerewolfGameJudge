/** Send manuscripts serially, publishing non-empty seats before waiting for other editors. */
import {
  getBotSeats,
  getStoryRelayTaskForSeat,
  getStoryRelayUserSeat,
  isValidStoryRelayText,
  STORY_RELAY_TEXT_MAX_LENGTH,
  type StoryRelayState,
} from '@game-judge/game-engine/games/storyrelay/public';

import {
  isRoomGoneFailure,
  presentRoomGone,
  RoomGoneError,
} from '@/features/room/link/presentRoomCommandFailure';
import {
  getRoomCommandFailureReason,
  isSuccessfulRoomCommand,
} from '@/features/room/link/roomCommandResult';
import {
  type RelayCollection,
  RelayLinkCancelledError,
} from '@/features/room/model/relayCollection';
import { waitForPendingRelayTask } from '@/features/room/model/relayEditors';
import type { StoryRelayRoomSession } from '@/games/storyrelay/model/StoryRelayRoomSession';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

export interface StoryRelayDraft {
  readonly text: string;
  readonly prompt?: string;
}

export function selectStoryRelaySeats(state: StoryRelayState, userId: string) {
  const mySeat = getStoryRelayUserSeat(state, userId);
  const seats = [
    ...(mySeat === null ? [] : [mySeat]),
    ...(state.hostUserId === userId ? getBotSeats(state.roster) : []),
  ];
  return seats.map((seat) => {
    const task = getStoryRelayTaskForSeat(state, seat);
    if (!task) throw new Error('Story Relay active task missing');
    return { seat, chainId: task.chainId, controlledSeat: seat === mySeat ? null : seat };
  });
}

export function storyRelayCollection(
  session: StoryRelayRoomSession,
  inputs: Pick<ReadonlyMap<number, StoryRelayDraft>, 'get'>,
): RelayCollection<StoryRelayState> {
  const textFor = (seat: number) => inputs.get(seat)?.text ?? '';
  return {
    select: selectStoryRelaySeats,
    async schedule(seats, submit) {
      const hasText = (seat: number) => Number(Boolean(textFor(seat).trim()));
      const ordered = [...seats].sort((a, b) => hasText(b.seat) - hasText(a.seat));
      for (const seat of ordered) {
        const ok = await submit(seat);
        if (!ok && (!hasText(seat.seat) || isValidStoryRelayText(textFor(seat.seat)))) return;
      }
    },
    async deliver({ scope, current, probeSignal, subscribe }) {
      const { roundId, stepIndex, chainId, controlledSeat, seat } = scope;
      const identity = { roundId, stepIndex, chainId };
      const draft = inputs.get(seat) ?? { text: '' };
      const blank = !draft.text.trim();
      if (!blank && !isValidStoryRelayText(draft.text))
        throw new Error(`正文超出长度限制（最多 ${STORY_RELAY_TEXT_MAX_LENGTH} 字）`);
      if (
        blank &&
        !(await waitForPendingRelayTask(
          scope,
          { subscribe },
          () => current() !== null,
          probeSignal,
        ))
      )
        return;
      if (!current()) return;
      const result = await session.dispatch(
        blank
          ? { ...identity, type: 'storyrelay.task.empty.submit' }
          : { ...identity, ...draft, type: 'storyrelay.text.submit' },
        { controlledSeat, label: '提交故事稿件', durable: true },
      );
      if (result.kind === 'cancelled') throw new RelayLinkCancelledError();
      if (!isSuccessfulRoomCommand(result)) {
        if (isRoomGoneFailure(result)) throw new RoomGoneError('提交故事稿件');
        throw new Error(getRoomCommandFailureReason(result));
      }
    },
    report(terminal) {
      const error =
        terminal.length === 1 ? terminal[0] : new AggregateError(terminal, '提交故事稿件失败');
      if (terminal.some((failure) => failure instanceof RoomGoneError)) {
        roomScreenLog.warn('Story relay submission found the room gone', {}, error);
        presentRoomGone('提交故事稿件失败');
        return;
      }
      handleError(error, {
        label: '提交故事稿件',
        logger: roomScreenLog,
        alertMessage: '收稿失败，请重试',
      });
    },
  };
}
