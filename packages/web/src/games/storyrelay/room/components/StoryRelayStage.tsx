/** Coordinates text tasks, collection controls and terminal stories within the shared room shell. */

import './StoryRelayStage.css';

import {
  getStoryRelayTaskForSeat,
  isValidStoryRelayText,
  matchesStoryRelayPrompt,
  type StoryRelayCommand,
  type StoryRelayState,
  type StoryRelayTask,
} from '@game-judge/game-engine/games/storyrelay/public';

import { Button } from '@/components/Button';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import {
  RoomWaitingCard,
  type RoomWaitingCardBody,
} from '@/features/room/components/RoomWaitingCard';
import { StageSettleRescue } from '@/features/room/components/StageSettleRescue';
import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { useRelayInputs } from '@/features/room/model/relayEditors';
import { STORY_RELAY_CONTENT_MAX_WIDTH } from '@/games/storyrelay/model/storyRelayLayout';
import type { StoryRelayRoomSession } from '@/games/storyrelay/model/StoryRelayRoomSession';
import { TESTIDS } from '@/testids';
import IconAlertCircleOutline from '~icons/ion/alert-circle-outline';
import IconBookOutline from '~icons/ion/book-outline';
import IconEyeOutline from '~icons/ion/eye-outline';
import IconHourglassOutline from '~icons/ion/hourglass-outline';
import IconRefreshOutline from '~icons/ion/refresh-outline';
import IconSwapHorizontalOutline from '~icons/ion/swap-horizontal-outline';

import {
  type StoryRelayFinalizationStatus,
  useStoryRelayAutoSubmission,
} from '../hooks/useStoryRelayAutoSubmission';
import { STORY_RELAY_ACTION_KEYS } from '../storyRelayActionKeys';
import { selectStoryRelaySeats, type StoryRelayDraft } from '../storyRelayCollection';
import { StoryRelayGallery } from './StoryRelayGallery';
import { StoryRelayTaskEditor } from './StoryRelayTaskEditor';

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
  readonly session: StoryRelayRoomSession;
  /** The room's single-flight submit; seat actions pass `{ controlledSeat }`. */
  readonly submit: ReadyRoomSession<StoryRelayState, StoryRelayCommand>['submit'];
  /** Opens the shared review at one story's page. */
  readonly openReview: (pageKey: string) => void;
}

function getStoryRelayWaitingCard(
  state: StoryRelayState,
  task: StoryRelayTask | null,
  finalization: StoryRelayFinalizationStatus,
  userId: string,
): RoomWaitingCardBody {
  if (state.phase === 'dealing') {
    return {
      tone: 'neutral',
      icon: <IconHourglassOutline />,
      title: '正在抽题',
      keepOnline: false,
    };
  }
  if (
    task === null &&
    (state.phase !== 'settling' || selectStoryRelaySeats(state, userId).length === 0)
  ) {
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
  let selfStatus: string | undefined;
  if (task !== null) {
    const chain = state.chains.find((candidate) => candidate.id === task.chainId);
    if (chain === undefined) throw new Error('[FAIL-FAST] Story Relay task chain missing');
    if (task.isSubmitted)
      selfStatus = chain.entries[task.stepIndex]?.kind === 'empty' ? '已交空白' : '已收稿';
  }
  if (state.phase === 'transition') {
    // The same last-step test as the engine's transition (storyrelay/domain/relay.ts).
    const isLast = state.completedAt !== null;
    return {
      tone: 'neutral',
      icon: isLast ? <IconBookOutline /> : <IconSwapHorizontalOutline />,
      title: '本棒已结束',
      detail: isLast ? '所有故事写完，马上揭晓。' : '马上交换任务，请不要透露刚才看到的内容。',
      selfStatus,
      keepOnline: false,
    };
  }
  // No 已收稿 pill on a failure: the host's own entry may be in while a bot's collection failed.
  if (finalization === 'failed') {
    return {
      tone: 'danger',
      icon: <IconAlertCircleOutline />,
      title: '收稿失败',
      keepOnline: 'icon-above',
    };
  }
  return {
    tone: 'neutral',
    icon: <IconHourglassOutline />,
    title: finalization === 'retrying' ? '正在自动重试' : '正在自动收稿',
    ...(selfStatus === undefined ? {} : { selfStatus }),
    keepOnline: 'icon-above',
  };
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
  userId,
  isHost,
  remainingSeconds,
  isOverdue,
  session,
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
  const inputs = useRelayInputs<StoryRelayDraft>(
    (seat, value) => {
      if (!isValidStoryRelayText(value.text)) return null;
      const current = session.getSnapshot();
      if (!current.room) throw new Error('Missing Story Relay editor identity');
      const task = getStoryRelayTaskForSeat(current.room.state, seat);
      if (!task) throw new Error('Missing Story Relay editor task');
      // Incomplete bank openings hand in a blank at timeout, so must never hold a draft lock.
      if (!matchesStoryRelayPrompt(value, task.promptChoices)) return null;
      return {
        roomId: current.identity.room.roomId,
        userId,
        roundId: task.roundId,
        stepIndex: task.stepIndex,
        chainId: task.chainId,
        seat,
      };
    },
    (seat) =>
      state.phase !== 'answering' &&
      (state.phase !== 'settling' || getStoryRelayTaskForSeat(state, seat)?.isSubmitted === true),
  );
  const finalizer = useStoryRelayAutoSubmission(state, userId, session, {
    get(seat) {
      const draft = inputs.get(seat);
      const task = getStoryRelayTaskForSeat(state, seat);
      return draft && task && matchesStoryRelayPrompt(draft, task.promptChoices)
        ? draft
        : undefined;
    },
  });
  const task = effectiveSeat === null ? null : getStoryRelayTaskForSeat(state, effectiveSeat);
  const isGallery = state.phase === 'gallery' || state.phase === 'ended';
  return (
    <div className="storyrelay-stage" data-testid={TESTIDS.storyRelayStage}>
      <StageSettleRescue
        remainingSeconds={remainingSeconds}
        isOverdue={isOverdue}
        isHost={isHost}
        retryKey={retryKey}
        waitingLabel="等待推进…"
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
          isExpired={remainingSeconds === 0}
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
            {...getStoryRelayWaitingCard(state, task, finalizer.status, userId)}
            action={
              finalizer.status === 'failed' ? (
                <Button variant="primary" fullWidth onClick={finalizer.retry}>
                  <IconRefreshOutline aria-hidden />
                  重试收稿
                </Button>
              ) : undefined
            }
            testId={TESTIDS.storyRelayWaitingCard}
          />
        </RoomTaskFrame>
      )}
    </div>
  );
}
