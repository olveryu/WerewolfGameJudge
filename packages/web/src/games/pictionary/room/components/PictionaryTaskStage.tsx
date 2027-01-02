/** Routes a live Pictionary step to the text task, drawing task, or a waiting card. */

import {
  getPictionaryExpectedKind,
  getPictionaryTaskForSeat,
  isPictionaryFinalStep,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';

import { ActionArt } from '@/components/ActionArt';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import {
  RoomWaitingCard,
  type RoomWaitingCardBody,
} from '@/features/room/components/RoomWaitingCard';
import { WorkEditor } from '@/features/room/components/WorkEditor';
import { TESTIDS } from '@/testids';

import { PictionaryDrawingTask } from './PictionaryDrawingTask';
import type { PictionaryTaskViewProps } from './PictionaryTaskLayout';
import { PictionaryTextTask } from './PictionaryTextTask';

/** The hand-over card: what the next leg asks for, or the gallery after the last one. */
function getTransitionCard(state: PictionaryState): RoomWaitingCardBody {
  if (isPictionaryFinalStep(state)) {
    return {
      tone: 'neutral',
      icon: <ActionArt name="paint" />,
      title: '即将揭晓画册',
      keepOnline: false,
    };
  }
  const isNextDrawing = getPictionaryExpectedKind(state.stepIndex + 1) === 'drawing';
  return {
    tone: 'neutral',
    icon: isNextDrawing ? <ActionArt name="paint" /> : <ActionArt name="speech" />,
    title: isNextDrawing ? '下一棒：画画' : '下一棒：猜词',
    detail: '马上交换任务，请不要透露刚才看到的内容。',
    keepOnline: false,
  };
}

const SPECTATOR_CARD: RoomWaitingCardBody = {
  tone: 'neutral',
  icon: <ActionArt name="eye" />,
  title: '正在旁观接龙',
  detail: '本轮开始后加入的玩家可以等待揭晓。',
  keepOnline: false,
};

/** A waiting card in the stage column, at its top. */
function PictionaryWaitingCard({ card }: { readonly card: RoomWaitingCardBody }) {
  return (
    <RoomTaskFrame
      gameType="pictionary"
      header={null}
      inset="wide"
      testId={TESTIDS.pictionaryStageFrame}
      footer={null}
    >
      <RoomWaitingCard variant="card" {...card} testId={TESTIDS.pictionaryWaitingCard} />
    </RoomTaskFrame>
  );
}

/** One live relay step for the viewer: their task, the transition, or spectating. */
export function PictionaryTaskStage({
  scope,
  inputs,
  state,
  effectiveSeat,
  controlledSeat,
  userId,
  submit,
  remainingSeconds,
  submitSequence,
  session,
}: Omit<PictionaryTaskViewProps, 'task' | 'effectiveSeat'> & {
  readonly effectiveSeat: number | null;
  readonly userId: string;
}) {
  if (state.phase === 'dealing') {
    return (
      <PictionaryWaitingCard
        card={{
          tone: 'neutral',
          icon: <ActionArt name="sand" />,
          title: '正在抽题',
          keepOnline: false,
        }}
      />
    );
  }
  if (state.phase === 'transition') {
    const entry =
      effectiveSeat === null
        ? null
        : getPictionaryTaskForSeat(state, effectiveSeat)?.chain.entries[state.stepIndex];
    const card = getTransitionCard(state);
    return (
      <PictionaryWaitingCard
        card={entry?.kind === 'missed' && entry.timedOut ? { ...card, detail: '未提交' } : card}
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
    <WorkEditor key={scope + effectiveSeat} slot={scope + effectiveSeat}>
      <TaskView
        scope={scope}
        key={`${state.roundId}:${state.stepIndex}:${task.chain.id}:${userId}`}
        inputs={inputs}
        state={state}
        task={task}
        effectiveSeat={effectiveSeat}
        submit={submit}
        session={session}
        submitSequence={submitSequence}
        controlledSeat={controlledSeat}
        remainingSeconds={remainingSeconds}
      />
    </WorkEditor>
  );
}
