/** Automatically submit current-page text through the platform's recoverable command queue. */

import {
  getBotSeats,
  getStoryRelayTaskForSeat,
  getStoryRelayUserSeat,
  STORY_RELAY_TEXT_MAX_LENGTH,
  type StoryRelayState,
} from '@game-judge/game-engine/games/storyrelay/public';
import { useEffect, useState } from 'react';

import {
  isRoomGoneFailure,
  presentRoomGone,
  RoomGoneError,
} from '@/features/room/link/presentRoomCommandFailure';
import {
  getRoomCommandFailureReason,
  isSuccessfulRoomCommand,
} from '@/features/room/link/roomCommandResult';
import { waitForPendingRelayTask } from '@/features/room/model/relayEditors';
import { type StoryRelayRoomSession } from '@/games/storyrelay/model/StoryRelayRoomSession';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

export type StoryRelayFinalizationStatus =
  'idle' | 'submitting' | 'retrying' | 'waiting' | 'failed';

function getStoryRelayOwnedTasks(state: StoryRelayState, userId: string) {
  const mySeat = getStoryRelayUserSeat(state, userId);
  const seats = [
    ...(mySeat === null ? [] : [mySeat]),
    ...(state.hostUserId === userId ? getBotSeats(state.roster) : []),
  ];
  return seats.map((seat) => {
    const task = getStoryRelayTaskForSeat(state, seat);
    if (task === null) throw new Error('Story Relay active task missing');
    return task;
  });
}

/** Collect all owned seats, including empty inputs, without persisting editable content. */
export function useStoryRelayAutoSubmission(
  state: StoryRelayState,
  userId: string,
  session: StoryRelayRoomSession,
  inputs: Pick<ReadonlyMap<number, string>, 'get'>,
) {
  const [recordedStatus, setRecordedStatus] = useState<{
    readonly settleKey: string;
    readonly status: StoryRelayFinalizationStatus;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const roundId = state.roundId;
  const stepIndex = state.stepIndex;
  const phase = state.phase;
  const settleKey = `${roundId}:${stepIndex}`;
  // A status belongs to the settle step that recorded it; every other phase reads as idle.
  const status =
    phase === 'settling' && recordedStatus?.settleKey === settleKey
      ? recordedStatus.status
      : 'idle';
  useEffect(() => {
    const initial = session.getSnapshot();
    if (initial.phase !== 'ready') return;
    if (phase !== 'settling') return;
    const setStatus = (next: StoryRelayFinalizationStatus) =>
      setRecordedStatus({ settleKey: `${roundId}:${stepIndex}`, status: next });
    let isMounted = true;
    const controller = new AbortController();
    let isRunning = false;
    let hasFailure = false;
    const run = async () => {
      if (!isMounted || isRunning || hasFailure) return;
      const current = session.getSnapshot();
      if (current.phase !== 'ready') return;
      if (current.status.kind !== 'live' || current.pendingDurableCount > 0) {
        setStatus('retrying');
        return;
      }
      if (
        current.room.state.roundId !== roundId ||
        current.room.state.stepIndex !== stepIndex ||
        current.room.state.phase !== 'settling'
      )
        return;
      isRunning = true;
      setStatus('submitting');
      try {
        const mySeat = getStoryRelayUserSeat(current.room.state, userId);
        let hasInvalidInputs = false;
        // Publish local text first: two host pages may be editing different bots.
        const tasks = getStoryRelayOwnedTasks(current.room.state, userId);
        const hasText = (seat: number) => Boolean(inputs.get(seat)?.trim());
        tasks.sort((a, b) => Number(hasText(b.authorSeat)) - Number(hasText(a.authorSeat)));
        for (const task of tasks) {
          if (task.isSubmitted) continue;
          const text = inputs.get(task.authorSeat) ?? '';
          if (text.length > STORY_RELAY_TEXT_MAX_LENGTH) {
            hasInvalidInputs = true;
            continue;
          }
          const identity = {
            roundId: task.roundId,
            stepIndex: task.stepIndex,
            chainId: task.chainId,
          };
          if (!text.trim()) {
            const taskStatus = () => {
              const latest = session.getSnapshot();
              if (
                !isMounted ||
                latest.phase !== 'ready' ||
                latest.epoch !== current.epoch ||
                latest.room.state.phase !== 'settling' ||
                latest.room.state.roundId !== roundId ||
                latest.room.state.stepIndex !== stepIndex
              )
                return 'obsolete';
              return getStoryRelayOwnedTasks(latest.room.state, userId).some(
                (item) =>
                  item.authorSeat === task.authorSeat &&
                  item.chainId === task.chainId &&
                  !item.isSubmitted,
              )
                ? 'pending'
                : 'done';
            };
            const ready = await waitForPendingRelayTask(
              { ...identity, roomId: current.identity.room.roomId, userId, seat: task.authorSeat },
              session,
              () => taskStatus() === 'pending',
              controller.signal,
            );
            const latest = taskStatus();
            if (latest === 'obsolete') return;
            if (!ready || latest === 'done') continue;
          }
          const result = await session.dispatch(
            text.trim().length === 0
              ? { type: 'storyrelay.task.empty.submit', ...identity }
              : { type: 'storyrelay.text.submit', ...identity, text },
            {
              controlledSeat: task.authorSeat === mySeat ? null : task.authorSeat,
              label: '提交故事稿件',
              durable: true,
            },
          );
          if (!isMounted) return;
          // The link epoch ended; the next epoch replays the persisted command.
          if (result.kind === 'cancelled') return;
          if (!isSuccessfulRoomCommand(result)) {
            const latest = session.getSnapshot();
            if (latest.phase === 'ready') {
              if (
                latest.room.state.chains.find((chain) => chain.id === task.chainId)?.entries[
                  task.stepIndex
                ] !== undefined
              )
                continue;
            }
            if (isRoomGoneFailure(result)) throw new RoomGoneError('提交故事稿件');
            throw new Error(getRoomCommandFailureReason(result));
          }
        }
        if (hasInvalidInputs) throw new Error('正文超过 512 字符');
        if (isMounted) setStatus('waiting');
      } catch (error: unknown) {
        if (isMounted) {
          hasFailure = true;
          setStatus('failed');
          if (error instanceof RoomGoneError) {
            roomScreenLog.warn('Story relay submission found the room gone', {}, error);
            presentRoomGone('提交故事稿件失败');
            return;
          }
          handleError(error, {
            label: '提交故事稿件',
            logger: roomScreenLog,
            alertMessage: '收稿失败，请重试',
          });
        }
      } finally {
        isRunning = false;
      }
    };
    const unsubscribe = session.subscribe(() => {
      void run();
    });
    void run();
    return () => {
      isMounted = false;
      controller.abort();
      unsubscribe();
    };
  }, [attempt, phase, roundId, session, stepIndex, userId, inputs]);
  return { status, retry: () => setAttempt((current) => current + 1) };
}
