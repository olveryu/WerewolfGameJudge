import { ActionArt } from '@/components/ActionArt';
import { useGroupHold } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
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
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { SubmissionControls } from '@/features/room/components/SubmissionControls';
import { TESTIDS } from '@/testids';

export interface DrawbluffDrawingTaskProps {
  readonly prompt: string;
  readonly elements: readonly DrawingElement[];
  readonly tool: DrawingTool;
  readonly color: DrawingColor;
  readonly width: DrawingWidth;
  readonly painter: DrawingPainter;
  readonly submitKey: SubmitKey;
  readonly remainingSeconds: number | null;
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
 * Drawing the dealt word: the word is the screen's one large line, the canvas and its toolbar
 * occupy the body and footer respectively. Rendered only for a seated artist who has not handed
 * in; while the submission holds the room the drawing freezes (the key shows busy itself).
 */
export function DrawbluffDrawingTask(props: DrawbluffDrawingTaskProps) {
  // The drawing is not a DraftFieldset field: it freezes while its submission holds the room.
  const drawingInFlight = useGroupHold('画里有话作画', 'any');
  const locked = drawingInFlight || props.remainingSeconds === 0;
  const toolbar = (
    <DrawingToolbar
      tool={props.tool}
      color={props.color}
      strokeWidth={props.width}
      canUndo={props.elements.length > 0}
      disabled={locked}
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
        <RoomTaskHeading
          icon={<ActionArt name="paint" />}
          title="画出你的题目"
          content={props.prompt}
        />
      }
      inset="wide"
      testId={TESTIDS.drawbluffDrawingTask}
      body="canvas"
      footer={
        <>
          {toolbar}
          <SubmissionControls
            remainingSeconds={props.remainingSeconds}
            editing
            busy={drawingInFlight}
            disabled={props.elements.length === 0}
            submitKey={props.submitKey}
            submitTestId={TESTIDS.drawbluffDrawingSubmit}
          />
        </>
      }
    >
      <div className="drawbluff-canvas-area">
        <div className={`drawbluff-canvas-media ${DRAWING_FIT_BOX_CLASS}`}>
          <div className={DRAWING_FIT_CLASS}>
            <DrawingCanvas
              elements={props.elements}
              tool={props.tool}
              color={props.color}
              strokeWidth={props.width}
              isEnabled={!locked}
              onElementChange={props.onElementChange}
              onElementComplete={props.onElementComplete}
              onFill={props.onFill}
              painter={props.painter}
              testId={TESTIDS.drawbluffCanvas}
              ariaLabel="我的画布"
            />
          </div>
        </div>
      </div>
    </RoomTaskFrame>
  );
}
