/** Coordinates text tasks, submission controls and terminal stories within the shared room shell. */

import './StoryRelayStage.css';

import {
  getBotSeats,
  getStoryRelayTaskForSeat,
  getStoryRelayUserSeat,
  isValidStoryRelayText,
  matchesStoryRelayPrompt,
  type StoryRelayCommand,
  type StoryRelayState,
  type StoryRelayTask,
} from '@game-judge/game-engine/games/storyrelay/public';

import { ActionArt } from '@/components/ActionArt';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import {
  RoomWaitingCard,
  type RoomWaitingCardBody,
} from '@/features/room/components/RoomWaitingCard';
import { StageSettleRescue } from '@/features/room/components/StageSettleRescue';
import { WorkCollection } from '@/features/room/components/WorkCollection';
import { WorkEditor } from '@/features/room/components/WorkEditor';
import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { workScope } from '@/features/room/services/localWork';
import { STORY_RELAY_CONTENT_MAX_WIDTH } from '@/games/storyrelay/model/storyRelayLayout';
import { TESTIDS } from '@/testids';

import { STORY_RELAY_ACTION_KEYS } from '../storyRelayActionKeys';
import { StoryRelayGallery } from './StoryRelayGallery';
import { StoryRelayTaskEditor } from './StoryRelayTaskEditor';

interface StoryRelayStageProps {
  readonly live?: boolean;
  readonly roomId: string;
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
      icon: <ActionArt name="sand" />,
      title: '正在抽题',
      keepOnline: false,
    };
  }
  if (task === null) {
    return state.phase === 'transition'
      ? {
          tone: 'neutral',
          icon: <ActionArt name="eye" />,
          title: state.config.stageLimitSeconds === null ? '全部收稿' : '本棒已结束',
          detail: '等待下一阶段',
          keepOnline: false,
        }
      : {
          tone: 'neutral',
          icon: <ActionArt name="eye" />,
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
      icon: isLast ? <ActionArt name="book" /> : <ActionArt name="cards" />,
      title: entry.kind === 'timeout' ? '未提交' : '本棒已结束',
      detail: isLast ? '所有故事写完，马上揭晓。' : '马上交换任务，请不要透露刚才看到的内容。',
      ...(entry.kind !== 'timeout' && {
        selfStatus: entry.kind === 'empty' ? '已交空白' : '已收稿',
      }),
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
  roomId,
  live = true,
  userId,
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
  const task = effectiveSeat === null ? null : getStoryRelayTaskForSeat(state, effectiveSeat);
  const isGallery = state.phase === 'gallery' || state.phase === 'ended';
  const scope = workScope('storyrelay', roomId, userId, state.roundId, state.stepIndex);
  const { roundId, stepIndex } = state;
  if (state.collecting && roundId !== null)
    return (
      <WorkCollection
        theme="storyrelay"
        subject="故事"
        next={
          stepIndex + 1 === state.config.numberOfPlayers
            ? '收齐后一起读完整的故事'
            : '收齐后交给下一棒续写'
        }
        skipped={state.skippedSeats}
        live={live}
        selectWork={(seat, work) => {
          const current = getStoryRelayTaskForSeat(state, seat);
          if (!current || work.kind !== 'text') throw new Error('Invalid story collection slot');
          if (!current.promptChoices.length) return work;
          const pair = work.lastValid;
          return pair &&
            isValidStoryRelayText(pair.text) &&
            matchesStoryRelayPrompt(pair, current.promptChoices)
            ? { kind: 'text', ...pair }
            : '没有完整包含所选题词的合规开头，无法交稿，请房主确认跳过。';
        }}
        scope={scope}
        seats={state.seatOrder}
        received={state.readySeats}
        mine={getStoryRelayUserSeat(state, userId)}
        bots={isHost ? getBotSeats(state.roster) : []}
        skip={
          isHost
            ? (seat, actionKey) =>
                submit(
                  '跳过本次作品',
                  { type: 'storyrelay.task.skip', roundId, stepIndex, seat },
                  { actionKey },
                )
            : null
        }
        upload={(seat, controlled, work) => {
          const current = getStoryRelayTaskForSeat(state, seat);
          if (!current || work.kind !== 'text') throw new Error('Invalid story collection slot');
          const identity = { roundId, stepIndex, chainId: current.chainId };
          return submit(
            '收取故事',
            work.text.trim()
              ? {
                  type: 'storyrelay.text.submit',
                  ...identity,
                  text: work.text,
                  ...(work.prompt ? { prompt: work.prompt } : {}),
                }
              : { type: 'storyrelay.task.empty.submit', ...identity },
            { controlledSeat: controlled, actionKey: null },
          );
        }}
      />
    );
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
        <WorkEditor key={scope + task.authorSeat} slot={scope + task.authorSeat}>
          <StoryRelayTaskEditor
            scope={scope}
            key={`${task.roundId}:${task.stepIndex}:${task.chainId}:${task.authorSeat}`}
            state={state}
            task={task}
            controlledSeat={controlledSeat}
            submit={submit}
            remainingSeconds={remainingSeconds}
          />
        </WorkEditor>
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
