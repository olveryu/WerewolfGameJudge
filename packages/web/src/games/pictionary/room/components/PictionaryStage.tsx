/** Routes authoritative Pictionary phases to the task, transition, gallery, and ended surfaces. */

import './PictionaryStage.css';

import {
  createPictionaryCommand,
  getBotSeats,
  getPictionaryExpectedKind,
  getPictionaryTaskForSeat,
  getPictionaryUserSeat,
  isPictionaryFinalStep,
  isValidPictionaryText,
  type PictionaryPublicCommand,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';
import { useState } from 'react';

import type { SeatDrawing } from '@/features/drawing/model/useSeatDrawingDraft';
import { StageSettleRescue } from '@/features/room/components/StageSettleRescue';
import { WorkCollection } from '@/features/room/components/WorkCollection';
import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { workScope } from '@/features/room/services/localWork';
import type { PictionaryRoomSession } from '@/games/pictionary/model/PictionaryRoomSession';
import { hasPictionaryInk } from '@/games/pictionary/services/renderPictionaryDrawing';

import { PICTIONARY_ACTION_KEYS } from '../pictionaryActionKeys';
import { submitPictionaryDrawing } from '../submitPictionaryDrawing';
import { PictionaryEndedStage, PictionaryGalleryStage } from './PictionaryGalleryStage';
import { PictionaryTaskStage } from './PictionaryTaskStage';

interface PictionaryStageProps {
  readonly live?: boolean;
  readonly roomId: string;
  readonly state: PictionaryState;
  readonly effectiveSeat: number | null;
  readonly controlledSeat: number | null;
  readonly userId: string;
  readonly isHost: boolean;
  /** Remaining seconds of the phase deadline, ticked by the room hook; null when it has none. */
  readonly remainingSeconds: number | null;
  /** The settle is overdue past its grace period: the host may retry it. */
  readonly isOverdue: boolean;
  readonly submitSequence: ReadyRoomSession<
    PictionaryState,
    PictionaryPublicCommand
  >['submitSequence'];
  readonly session: PictionaryRoomSession;
  /** The room's single-flight submit; seat actions pass `{ controlledSeat }`. */
  readonly submit: ReadyRoomSession<PictionaryState, PictionaryPublicCommand>['submit'];
  /** Opens the shared review at one album's page. */
  readonly openReview: (pageKey: string) => void;
}

/** Remounts per round, step and user so local drafts never leak across tasks. */
export function PictionaryStage(props: PictionaryStageProps) {
  return (
    <PictionaryStageContent
      key={`${props.state.roundId}:${props.state.stepIndex}:${props.userId}`}
      {...props}
    />
  );
}

function PictionaryStageContent({
  roomId,
  live = true,
  state,
  effectiveSeat,
  controlledSeat,
  userId,
  isHost,
  remainingSeconds,
  isOverdue,
  session,
  submitSequence,
  submit,
  openReview,
}: PictionaryStageProps) {
  if (state.phase === 'lobby') {
    throw new Error('[FAIL-FAST] Pictionary lobby must use the shared seat workspace');
  }
  const [inputs] = useState(() => new Map<number, string | SeatDrawing>());
  const { roundId, stepIndex } = state;
  const scope = workScope('pictionary', roomId, userId, roundId, stepIndex);
  if (state.collecting && roundId !== null)
    return (
      <WorkCollection
        theme="pictionary"
        subject={getPictionaryExpectedKind(stepIndex) === 'drawing' ? '画作' : '描述'}
        next={isPictionaryFinalStep(state) ? '收齐后一起翻开画册' : '收齐后传给下一棒'}
        skipped={state.skippedSeats}
        live={live}
        selectWork={(seat, work) => {
          const task = getPictionaryTaskForSeat(state, seat);
          if (!task || work.kind !== task.expectedKind)
            throw new Error('Invalid Pictionary collection slot');
          if (!task.promptChoices.length) return work;
          return work.kind === 'text' &&
            isValidPictionaryText(work.text) &&
            task.promptChoices.includes(work.text)
            ? work
            : '没有选定本席候选题，无法交稿，请房主确认跳过。';
        }}
        scope={scope}
        seats={state.seatOrder}
        received={state.readySeats}
        mine={getPictionaryUserSeat(state, userId)}
        bots={isHost ? getBotSeats(state.roster) : []}
        skip={
          isHost
            ? (seat, actionKey) =>
                submit(
                  '跳过本次作品',
                  { type: 'pictionary.task.skip', roundId, stepIndex, seat },
                  { actionKey },
                )
            : null
        }
        upload={(seat, controlled, work) => {
          if (work.kind === 'drawing' && hasPictionaryInk(work.elements))
            return submitSequence('收取画作', { actionKey: null }, (step) =>
              submitPictionaryDrawing(step, session, state, seat, controlled, {
                elements: work.elements,
                redoElements: [],
              }),
            );
          return submit(
            '收取作品',
            createPictionaryCommand(
              state,
              work.kind === 'text' && work.text.trim()
                ? { type: 'pictionary.text.submit', text: work.text }
                : { type: 'pictionary.task.empty.submit' },
              seat,
            ),
            { controlledSeat: controlled, actionKey: null },
          );
        }}
      />
    );
  if (state.phase === 'gallery') {
    return (
      <div className="pictionary-stage">
        <PictionaryGalleryStage
          state={state}
          isHost={isHost}
          submit={submit}
          remainingSeconds={remainingSeconds}
          isOverdue={isOverdue}
        />
      </div>
    );
  }
  if (state.phase === 'ended') {
    return (
      <div className="pictionary-stage">
        <PictionaryEndedStage state={state} openReview={openReview} />
      </div>
    );
  }
  const retryKey = commandSubmitKey(PICTIONARY_ACTION_KEYS.retrySettle, '重新推进', (actionKey) =>
    submit(
      '重新推进',
      createPictionaryCommand(state, { type: 'pictionary.phase.retrySettle' }, null),
      { durable: true, actionKey },
    ),
  );
  return (
    <div className="pictionary-stage">
      <StageSettleRescue
        remainingSeconds={remainingSeconds}
        isOverdue={isOverdue}
        isHost={isHost}
        retryKey={retryKey}
        waitingLabel={state.phase === 'answering' ? null : '等待推进…'}
      />
      <PictionaryTaskStage
        scope={scope}
        inputs={inputs}
        submitSequence={submitSequence}
        session={session}
        state={state}
        effectiveSeat={effectiveSeat}
        controlledSeat={controlledSeat}
        userId={userId}
        submit={submit}
        remainingSeconds={remainingSeconds}
      />
    </div>
  );
}
