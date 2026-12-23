/** Coordinates text tasks, submission controls and terminal stories within the shared room shell. */

import './StoryRelayStage.css';

import {
  getStoryRelayTaskForSeat,
  type StoryRelayCommand,
  type StoryRelayState,
  type StoryRelayTask,
} from '@game-judge/game-engine/games/storyrelay/public';
import { useState } from 'react';

import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import {
  RoomWaitingCard,
  type RoomWaitingCardBody,
} from '@/features/room/components/RoomWaitingCard';
import { StageSettleRescue } from '@/features/room/components/StageSettleRescue';
import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { STORY_RELAY_CONTENT_MAX_WIDTH } from '@/games/storyrelay/model/storyRelayLayout';
import { TESTIDS } from '@/testids';
import IconBookOutline from '~icons/ion/book-outline';
import IconEyeOutline from '~icons/ion/eye-outline';
import IconHourglassOutline from '~icons/ion/hourglass-outline';
import IconSwapHorizontalOutline from '~icons/ion/swap-horizontal-outline';

import { STORY_RELAY_ACTION_KEYS } from '../storyRelayActionKeys';
import { StoryRelayGallery } from './StoryRelayGallery';
import { type StoryRelayDraft, StoryRelayTaskEditor } from './StoryRelayTaskEditor';

interface StoryRelayStageProps {
  readonly state: StoryRelayState;
  readonly effectiveSeat: number | null;
  readonly controlledSeat: number | null;
  readonly userId: string;
  readonly isHost: boolean;
  /** Remaining seconds of the phase deadline, ticked by the room hook; null when it has none. */
  readonly remainingSeconds: number | null;
  /** The settle is overdue past its grace period: the host may retry it. */
  readonly isOverdue: boolean;
  /** The room's single-flight submit; seat actions pass `{ controlledSeat }`. */
  readonly submit: ReadyRoomSession<StoryRelayState, StoryRelayCommand>['submit'];
  /** Opens the shared review at one story's page. */
  readonly openReview: (pageKey: string) => void;
}

function getStoryRelayWaitingCard(
  state: StoryRelayState,
  task: StoryRelayTask | null,
): RoomWaitingCardBody {
  if (state.phase === 'dealing') {
    return {
      tone: 'neutral',
      icon: <IconHourglassOutline />,
      title: '正在抽题',
      keepOnline: false,
    };
  }
  if (task === null) {
    return state.phase === 'transition'
      ? {
          tone: 'neutral',
          icon: <IconEyeOutline />,
          title: '全部收稿',
          detail: '等待下一阶段',
          keepOnline: false,
        }
      : {
          tone: 'neutral',
          icon: <IconEyeOutline />,
          title: '旁观中',
          detail: '等待故事揭晓',
          keepOnline: false,
        };
  }
  if (state.phase === 'transition') {
    const chain = state.chains.find((candidate) => candidate.id === task.chainId);
    const entry = chain?.entries[task.stepIndex];
    if (!entry) throw new Error('[FAIL-FAST] Story Relay submitted passage missing');
    // The same last-step test as the engine's transition (storyrelay/domain/relay.ts).
    const isLast = state.completedAt !== null;
    return {
      tone: 'neutral',
      icon: isLast ? <IconBookOutline /> : <IconSwapHorizontalOutline />,
      title: '本棒已结束',
      detail: isLast ? '所有故事写完，马上揭晓。' : '马上交换任务，请不要透露刚才看到的内容。',
      selfStatus: entry.kind === 'empty' ? '已交空白' : '已收稿',
      keepOnline: false,
    };
  }
  throw new Error('[FAIL-FAST] Unexpected Story Relay waiting phase');
}

/** Routes authoritative phases without computing game transitions on the client. */
export function StoryRelayStage(props: StoryRelayStageProps) {
  return (
    <StoryRelayStageContent
      key={`${props.state.roundId}:${props.state.stepIndex}:${props.userId}`}
      {...props}
    />
  );
}

function StoryRelayStageContent({
  state,
  effectiveSeat,
  controlledSeat,
  isHost,
  remainingSeconds,
  isOverdue,
  submit,
  openReview,
}: StoryRelayStageProps) {
  if (state.phase === 'lobby') {
    throw new Error('[FAIL-FAST] Story Relay lobby must use the shared seat workspace');
  }
  const retryKey = commandSubmitKey(STORY_RELAY_ACTION_KEYS.retrySettle, '重新推进', (actionKey) =>
    submit(
      '重新推进',
      { type: 'storyrelay.phase.retrySettle', phaseRevision: state.phaseRevision },
      { actionKey },
    ),
  );
  const [inputs] = useState(() => new Map<number, StoryRelayDraft>());
  const task = effectiveSeat === null ? null : getStoryRelayTaskForSeat(state, effectiveSeat);
  const isGallery = state.phase === 'gallery' || state.phase === 'ended';
  return (
    <div className="storyrelay-stage" data-testid={TESTIDS.storyRelayStage}>
      <StageSettleRescue
        remainingSeconds={remainingSeconds}
        isOverdue={isOverdue}
        isHost={isHost}
        retryKey={retryKey}
        waitingLabel={state.phase === 'answering' ? null : '等待推进…'}
      />
      {isGallery ? (
        <StoryRelayGallery
          state={state}
          isHost={isHost}
          submit={submit}
          openReview={openReview}
          remainingSeconds={remainingSeconds}
          isOverdue={isOverdue}
          retryKey={retryKey}
        />
      ) : state.phase === 'answering' && task !== null ? (
        <StoryRelayTaskEditor
          key={`${task.roundId}:${task.stepIndex}:${task.chainId}:${task.authorSeat}`}
          state={state}
          task={task}
          inputs={inputs}
          controlledSeat={controlledSeat}
          submit={submit}
          remainingSeconds={remainingSeconds}
        />
      ) : (
        <RoomTaskFrame
          gameType="storyrelay"
          maxWidth={STORY_RELAY_CONTENT_MAX_WIDTH}
          testId={TESTIDS.storyRelayTask}
          inset="wide"
          header={null}
          footer={null}
        >
          <RoomWaitingCard
            variant="card"
            {...getStoryRelayWaitingCard(state, task)}
            testId={TESTIDS.storyRelayWaitingCard}
          />
        </RoomTaskFrame>
      )}
    </div>
  );
}
