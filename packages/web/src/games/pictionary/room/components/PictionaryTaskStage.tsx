/** Routes a live Pictionary step to the text task, drawing task, or a waiting card. */

import {
  getPictionaryExpectedKind,
  getPictionaryTaskForSeat,
  isPictionaryFinalStep,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';

import { Button } from '@/components/Button';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import {
  RoomWaitingCard,
  type RoomWaitingCardBody,
} from '@/features/room/components/RoomWaitingCard';
import { TESTIDS } from '@/testids';
import IconAlertCircleOutline from '~icons/ion/alert-circle-outline';
import IconBrushOutline from '~icons/ion/brush-outline';
import IconChatbubbleEllipsesOutline from '~icons/ion/chatbubble-ellipses-outline';
import IconCheckmarkCircleOutline from '~icons/ion/checkmark-circle-outline';
import IconEyeOutline from '~icons/ion/eye-outline';
import IconHourglassOutline from '~icons/ion/hourglass-outline';
import IconImagesOutline from '~icons/ion/images-outline';
import IconRefreshOutline from '~icons/ion/refresh-outline';

import type { PictionarySubmissionStatus } from '../hooks/usePictionaryAutoSubmission';
import { selectPictionarySeats } from '../pictionaryCollection';
import { PictionaryDrawingTask } from './PictionaryDrawingTask';
import type { PictionaryTaskViewProps } from './PictionaryTaskLayout';
import { PictionaryTextTask } from './PictionaryTextTask';

/** The hand-over card: what the next leg asks for, or the gallery after the last one. */
function getTransitionCard(state: PictionaryState): RoomWaitingCardBody {
  if (isPictionaryFinalStep(state)) {
    return {
      tone: 'neutral',
      icon: <IconImagesOutline />,
      title: '即将揭晓画册',
      keepOnline: false,
    };
  }
  const isNextDrawing = getPictionaryExpectedKind(state.stepIndex + 1) === 'drawing';
  return {
    tone: 'neutral',
    icon: isNextDrawing ? <IconBrushOutline /> : <IconChatbubbleEllipsesOutline />,
    title: isNextDrawing ? '下一棒：画画' : '下一棒：猜词',
    detail: '马上交换任务，请不要透露刚才看到的内容。',
    keepOnline: false,
  };
}

/** The seated viewer's own collection state while the last entries are gathered. */
function getSettlingCard(status: PictionarySubmissionStatus): RoomWaitingCardBody {
  switch (status) {
    case 'failed':
      return {
        tone: 'danger',
        icon: <IconAlertCircleOutline />,
        title: '内容发送失败',
        keepOnline: 'icon-inline',
      };
    case 'retrying':
      return {
        tone: 'neutral',
        icon: <IconHourglassOutline />,
        title: '发送暂未成功，正在自动重试',
        keepOnline: 'icon-inline',
      };
    case 'waiting':
      return {
        tone: 'success',
        icon: <IconCheckmarkCircleOutline />,
        title: '你的内容已处理，正在等待其他玩家',
        keepOnline: 'icon-inline',
      };
    case 'idle':
    case 'submitting':
      return {
        tone: 'neutral',
        icon: <IconHourglassOutline />,
        title: '正在自动提交本棒内容',
        keepOnline: 'icon-inline',
      };
  }
}

const SPECTATOR_CARD: RoomWaitingCardBody = {
  tone: 'neutral',
  icon: <IconEyeOutline />,
  title: '正在旁观接龙',
  detail: '本轮开始后加入的玩家可以等待揭晓。',
  keepOnline: false,
};

/** A waiting card in the stage column, at its top. */
function PictionaryWaitingCard({
  card,
  onRetry,
}: {
  readonly card: RoomWaitingCardBody;
  /** The retry key, only on a failed collection. */
  readonly onRetry?: () => void;
}) {
  return (
    <RoomTaskFrame
      gameType="pictionary"
      header={null}
      inset="wide"
      testId={TESTIDS.pictionaryStageFrame}
      footer={null}
    >
      <RoomWaitingCard
        variant="card"
        {...card}
        action={
          onRetry === undefined ? undefined : (
            <Button variant="primary" fullWidth onClick={onRetry}>
              <IconRefreshOutline aria-hidden />
              重试发送
            </Button>
          )
        }
        testId={TESTIDS.pictionaryWaitingCard}
      />
    </RoomTaskFrame>
  );
}

/** One live relay step for the viewer: their task, the transition, settling, or spectating. */
export function PictionaryTaskStage({
  inputs,
  state,
  effectiveSeat,
  controlledSeat,
  userId,
  submit,
  isExpired,
  autoSubmission,
}: Omit<PictionaryTaskViewProps, 'task' | 'effectiveSeat'> & {
  readonly effectiveSeat: number | null;
  readonly userId: string;
  readonly autoSubmission: {
    readonly status: PictionarySubmissionStatus;
    readonly retry: () => void;
  };
}) {
  if (state.phase === 'dealing') {
    return (
      <PictionaryWaitingCard
        card={{
          tone: 'neutral',
          icon: <IconHourglassOutline />,
          title: '正在抽题',
          keepOnline: false,
        }}
      />
    );
  }
  if (state.phase === 'transition') {
    return <PictionaryWaitingCard card={getTransitionCard(state)} />;
  }
  if (state.phase === 'settling' && selectPictionarySeats(state, userId).length > 0) {
    return (
      <PictionaryWaitingCard
        card={getSettlingCard(autoSubmission.status)}
        onRetry={autoSubmission.status === 'failed' ? autoSubmission.retry : undefined}
      />
    );
  }
  if (effectiveSeat === null) {
    return <PictionaryWaitingCard card={SPECTATOR_CARD} />;
  }
  const task = getPictionaryTaskForSeat(state, effectiveSeat);
  if (task === null) {
    throw new Error('[FAIL-FAST] Seated Pictionary player has no task');
  }
  const TaskView = task.expectedKind === 'text' ? PictionaryTextTask : PictionaryDrawingTask;
  return (
    <TaskView
      key={`${state.roundId}:${state.stepIndex}:${task.chain.id}:${userId}`}
      inputs={inputs}
      state={state}
      task={task}
      effectiveSeat={effectiveSeat}
      submit={submit}
      controlledSeat={controlledSeat}
      isExpired={isExpired}
    />
  );
}
