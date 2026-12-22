/** Shared Pictionary task layout pieces: 4:3 media fit and the game's drawing canvas. */

import type {
  PictionaryPublicCommand,
  PictionaryState,
  PictionaryTask,
} from '@game-judge/game-engine/games/pictionary/public';
import type { ReactNode } from 'react';

import {
  DrawingCanvas,
  type DrawingCanvasGameProps,
} from '@/features/drawing/components/DrawingCanvas';
import { DRAWING_FIT_BOX_CLASS, DRAWING_FIT_CLASS } from '@/features/drawing/components/drawingFit';
import type { SeatDrawing } from '@/features/drawing/model/useSeatDrawingDraft';
import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import type { PictionaryRoomSession } from '@/games/pictionary/model/PictionaryRoomSession';
import { pictionaryDrawingPainter } from '@/games/pictionary/services/renderPictionaryDrawing';
import { TESTIDS } from '@/testids';

/** Props shared by the text and drawing task views. */
export interface PictionaryTaskViewProps {
  readonly inputs: Map<number, string | SeatDrawing>;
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

/** Fits a 4:3 child into the remaining task area without cropping, top-aligned under the heading. */
export function PictionaryTaskMedia({ children }: { readonly children: ReactNode }) {
  return (
    <div className={`pictionary-task-media ${DRAWING_FIT_BOX_CLASS}`}>
      <div className={DRAWING_FIT_CLASS}>{children}</div>
    </div>
  );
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
