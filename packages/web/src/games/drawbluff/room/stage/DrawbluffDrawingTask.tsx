import { useGroupHold } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { ReadyToggleButton } from '@/components/ReadyToggleButton';
import { DrawingCanvas } from '@/features/drawing/components/DrawingCanvas';
import { DRAWING_FIT_BOX_CLASS, DRAWING_FIT_CLASS } from '@/features/drawing/components/drawingFit';
import { DrawingToolbar } from '@/features/drawing/components/DrawingToolbar';
import {
  DRAWING_PALETTE,
  DRAWING_WIDTHS,
  type DrawingColor,
  type DrawingElement,
  type DrawingPoint,
  type DrawingTool,
  type DrawingWidth,
} from '@/features/drawing/model/drawing';
import type { DrawingPainter } from '@/features/drawing/services/createDrawingRenderer';
import { ReadyCountdownStatus } from '@/features/room/components/ReadyCountdownStatus';
import { RoomTaskFrame, useRoomTaskSplit } from '@/features/room/components/RoomTaskFrame';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { TESTIDS } from '@/testids';
import IconBrushOutline from '~icons/ion/brush-outline';

import { DRAWBLUFF_STAGE_MAX_WIDTH } from './drawbluffStageLayout';

export interface DrawbluffDrawingTaskProps {
  readonly prompt: string;
  readonly elements: readonly DrawingElement[];
  readonly tool: DrawingTool;
  readonly color: DrawingColor;
  readonly width: DrawingWidth;
  readonly painter: DrawingPainter;
  /** 「完成编辑 / 继续编辑」: the drawing stays on this device until the settle countdown ends. */
  readonly ready: {
    readonly isReady: boolean;
    /** Every artist done: the settle countdown's deadline, or null while someone still draws. */
    readonly deadlineAt: number | null;
    /** The countdown ran out: the stage is closing and nothing changes any more. */
    readonly isExpired: boolean;
    readonly submit: SubmitKey;
  };
  readonly onToolChange: (tool: DrawingTool) => void;
  readonly onColorChange: (color: string) => void;
  readonly onWidthChange: (width: number) => void;
  readonly onElementComplete: (element: DrawingElement) => void;
  readonly onElementChange: (element: DrawingElement) => void;
  readonly onFill: (point: DrawingPoint) => void;
  readonly onUndo: () => void;
  readonly onClear: () => void;
}

/**
 * Drawing the dealt word, untimed: the word is the screen's one large line, the canvas and its
 * toolbar fill the body (split, the toolbar joins the footer), and the footer holds the ready key
 * with the shared countdown line above it. 「完成编辑」 locks the canvas; 「继续编辑」 unlocks it
 * until every artist is done and the 5 s settle countdown ends, after which the drawings upload.
 */
export function DrawbluffDrawingTask(props: DrawbluffDrawingTaskProps) {
  // The drawing is not a DraftFieldset field: it freezes while a room command is in flight.
  const commandInFlight = useGroupHold('画里有话作画', 'any');
  const { isReady, deadlineAt, isExpired, submit } = props.ready;
  const canEdit = !isReady && !commandInFlight && !isExpired;
  // Split, the tools join the ready key in the side column beside the canvas (RoomTaskFrame.css).
  const isSplit = useRoomTaskSplit('canvas');
  const toolbar = (
    <DrawingToolbar
      tool={props.tool}
      color={props.color}
      strokeWidth={props.width}
      canUndo={props.elements.length > 0}
      disabled={!canEdit}
      palette={DRAWING_PALETTE}
      widths={DRAWING_WIDTHS}
      onToolChange={props.onToolChange}
      onColorChange={props.onColorChange}
      onWidthChange={props.onWidthChange}
      onUndo={props.onUndo}
      onClear={props.onClear}
    />
  );
  return (
    <RoomTaskFrame
      gameType="drawbluff"
      header={
        <RoomTaskHeading icon={<IconBrushOutline />} title="画出你的题目" content={props.prompt} />
      }
      maxWidth={DRAWBLUFF_STAGE_MAX_WIDTH}
      inset="wide"
      testId={TESTIDS.drawbluffDrawingTask}
      body="canvas"
      footer={
        <>
          {isSplit && toolbar}
          <ReadyCountdownStatus
            isReady={isReady}
            deadlineAt={deadlineAt}
            waitingTitle="画好了，等其他人画完"
            waitingTestId={TESTIDS.drawbluffDrawingReadyStatus}
          />
          <ReadyToggleButton
            isReady={isReady}
            submit={submit}
            disabled={isExpired || (!isReady && props.elements.length === 0)}
            data-testid={TESTIDS.drawbluffDrawingReadyButton}
          >
            {isReady ? '继续编辑' : '完成编辑'}
          </ReadyToggleButton>
        </>
      }
    >
      <div className="drawbluff-canvas-area" data-arrangement={isSplit ? 'split' : 'column'}>
        <div className={`drawbluff-canvas-media ${DRAWING_FIT_BOX_CLASS}`}>
          <div className={DRAWING_FIT_CLASS}>
            <DrawingCanvas
              elements={props.elements}
              tool={props.tool}
              color={props.color}
              strokeWidth={props.width}
              isEnabled={canEdit}
              onElementChange={props.onElementChange}
              onElementComplete={props.onElementComplete}
              onFill={props.onFill}
              painter={props.painter}
              testId={TESTIDS.drawbluffCanvas}
              ariaLabel="我的画布"
            />
          </div>
        </div>
        {!isSplit && toolbar}
      </div>
    </RoomTaskFrame>
  );
}
