/** Routes authoritative Pictionary phases to the task, transition, gallery, and ended surfaces. */

import './PictionaryStage.css';

import {
  createPictionaryCommand,
  getPictionaryTaskForSeat,
  type PictionaryPublicCommand,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';

import type { SeatDrawing } from '@/features/drawing/model/useSeatDrawingDraft';
import { StageSettleRescue } from '@/features/room/components/StageSettleRescue';
import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { useRelayInputs } from '@/features/room/model/relayEditors';
import type { PictionaryRoomSession } from '@/games/pictionary/model/PictionaryRoomSession';
import { hasPictionaryInk } from '@/games/pictionary/services/renderPictionaryDrawing';

import { usePictionaryAutoSubmission } from '../hooks/usePictionaryAutoSubmission';
import { PICTIONARY_ACTION_KEYS } from '../pictionaryActionKeys';
import { PictionaryEndedStage, PictionaryGalleryStage } from './PictionaryGalleryStage';
import { PictionaryTaskStage } from './PictionaryTaskStage';

interface PictionaryStageProps {
  readonly state: PictionaryState;
  readonly effectiveSeat: number | null;
  readonly controlledSeat: number | null;
  readonly userId: string;
  readonly isHost: boolean;
  /** Remaining seconds of the phase deadline, ticked by the room hook; null when it has none. */
  readonly remainingSeconds: number | null;
  /** The settle is overdue past its grace period: the host may retry it. */
  readonly isOverdue: boolean;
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
}: PictionaryStageProps) {
  if (state.phase === 'lobby') {
    throw new Error('[FAIL-FAST] Pictionary lobby must use the shared seat workspace');
  }
  const inputs = useRelayInputs<string | SeatDrawing>(
    (seat, value) => {
      if (typeof value === 'string' ? value === '' : !value.hasInput) return null;
      const current = session.getSnapshot();
      if (!current.room || !current.room.state.roundId)
        throw new Error('Missing Pictionary editor identity');
      const task = getPictionaryTaskForSeat(current.room.state, seat);
      if (!task) throw new Error('Missing Pictionary editor task');
      return {
        roomId: current.identity.room.roomId,
        userId,
        roundId: current.room.state.roundId,
        stepIndex: current.room.state.stepIndex,
        chainId: task.chain.id,
        seat,
      };
    },
    (seat) =>
      state.phase !== 'answering' &&
      (state.phase !== 'settling' ||
        getPictionaryTaskForSeat(state, seat)?.chain.entries[state.stepIndex] !== undefined),
  );
  const autoSubmission = usePictionaryAutoSubmission(state, userId, session, {
    get(seat) {
      const input = inputs.get(seat);
      if (typeof input === 'string') return input;
      if (!input?.hasInput) return undefined;
      const drawing = input.snapshot();
      if (hasPictionaryInk(drawing.elements)) return drawing;
      // A visually empty editor must not wait on its own cross-tab ownership claim.
      inputs.release(seat);
      return undefined;
    },
  });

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
        waitingLabel="等待推进…"
      />
      <PictionaryTaskStage
        inputs={inputs}
        state={state}
        effectiveSeat={effectiveSeat}
        controlledSeat={controlledSeat}
        userId={userId}
        submit={submit}
        isExpired={remainingSeconds === 0}
        autoSubmission={autoSubmission}
      />
    </div>
  );
}
