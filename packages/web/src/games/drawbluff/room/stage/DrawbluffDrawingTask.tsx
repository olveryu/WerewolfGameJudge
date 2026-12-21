import { Button } from '@/components/Button';
import { useGroupHold } from '@/components/keyGroup';
import type { KeySpec } from '@/components/keyPress';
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
  readonly submitPress: KeySpec;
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
 * fill the body (split, the toolbar joins the footer), 完成作画 sits in the footer. Rendered only for a seated artist who has not handed
 * in; while the submission holds the room the drawing freezes (the key shows busy itself).
 */
export function DrawbluffDrawingTask(props: DrawbluffDrawingTaskProps) {
  // The drawing is not a DraftFieldset field: it freezes while its submission holds the room.
  const drawingInFlight = useGroupHold('画里有话作画', 'any');
  // Split, the tools join 完成作画 in the side column beside the canvas (RoomTaskFrame.css).
  const isSplit = useRoomTaskSplit('canvas');
  const toolbar = (
    <DrawingToolbar
      tool={props.tool}
      color={props.color}
      strokeWidth={props.width}
      canUndo={props.elements.length > 0}
      disabled={drawingInFlight}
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
          <Button {...props.submitPress}>完成作画</Button>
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
              isEnabled={!drawingInFlight}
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
