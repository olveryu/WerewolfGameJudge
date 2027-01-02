/** Shared Pictionary task props and the game's drawing canvas. */

import type {
  PictionaryPublicCommand,
  PictionaryState,
  PictionaryTask,
} from '@game-judge/game-engine/games/pictionary/public';

import {
  DrawingCanvas,
  type DrawingCanvasGameProps,
} from '@/features/drawing/components/DrawingCanvas';
import type { SeatDrawing } from '@/features/drawing/model/useSeatDrawingDraft';
import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import type { PictionaryRoomSession } from '@/games/pictionary/model/PictionaryRoomSession';
import { pictionaryDrawingPainter } from '@/games/pictionary/services/renderPictionaryDrawing';
import { TESTIDS } from '@/testids';

/** Props shared by the text and drawing task views. */
export interface PictionaryTaskViewProps {
  readonly inputs: Map<number, string | SeatDrawing>;
  readonly scope: string;
  readonly state: PictionaryState;
  readonly task: PictionaryTask;
  readonly effectiveSeat: number;
  readonly session: PictionaryRoomSession;
  readonly submitSequence: ReadyRoomSession<
    PictionaryState,
    PictionaryPublicCommand
  >['submitSequence'];
  readonly submit: ReadyRoomSession<PictionaryState, PictionaryPublicCommand>['submit'];
  readonly controlledSeat: number | null;
  readonly remainingSeconds: number | null;
}

/** The shared drawing canvas bound to Pictionary's painter, test id and label. */
export function PictionaryDrawingCanvas(props: DrawingCanvasGameProps) {
  return (
    <DrawingCanvas
      {...props}
      painter={pictionaryDrawingPainter}
      testId={TESTIDS.pictionaryDrawingCanvas}
      ariaLabel="绘画画布"
    />
  );
}
