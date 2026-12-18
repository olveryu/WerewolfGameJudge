/** Pictionary drawing task: draw the previous prompt on the shared canvas with the toolbar. */

import { createPictionaryCommand } from '@game-judge/game-engine/games/pictionary/public';
import { useLayoutEffect, useRef, useState } from 'react';

import { useKeyGroupContext } from '@/components/keyGroup';
import { ReadyToggleButton } from '@/components/ReadyToggleButton';
import { DrawingToolbar } from '@/features/drawing/components/DrawingToolbar';
import {
  DRAWING_PALETTE,
  DRAWING_WIDTHS,
  type DrawingColor,
  type DrawingElement,
  type DrawingPoint,
  type DrawingTool,
  type DrawingWidth,
  isDrawingColor,
} from '@/features/drawing/model/drawing';
import { useSeatDrawingDraft } from '@/features/drawing/model/useSeatDrawingDraft';
import { ReadyCountdownStatus } from '@/features/room/components/ReadyCountdownStatus';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { confirmAction } from '@/features/room/confirm';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import {
  createPictionaryFillElement,
  hasPictionaryInk,
} from '@/games/pictionary/services/renderPictionaryDrawing';
import { TESTIDS } from '@/testids';
import { dismissAlert } from '@/utils/alert';
import { showDismissAlert } from '@/utils/alertPresets';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';
import IconBrushOutline from '~icons/ion/brush-outline';

import { PICTIONARY_ACTION_KEYS } from '../pictionaryActionKeys';
import {
  PICTIONARY_STAGE_MAX_WIDTH,
  PictionaryDrawingCanvas,
  PictionaryTaskMedia,
  type PictionaryTaskViewProps,
} from './PictionaryTaskLayout';

/** Draws the previous text (or a free drawing after a missed step), with a ready toggle. */
export function PictionaryDrawingTask({
  inputs,
  state,
  task,
  effectiveSeat,
  submit,
  controlledSeat,
  isExpired,
}: PictionaryTaskViewProps) {
  // Editing freezes while any room command runs (the room's group, RoomShell).
  const commands = useKeyGroupContext('画画接龙画画');
  const { draft, updateDraft, persistElement, snapshot } = useSeatDrawingDraft(
    inputs,
    effectiveSeat,
  );
  const [tool, setTool] = useState<DrawingTool>('brush');
  const [color, setColor] = useState<DrawingColor>(DRAWING_PALETTE[0].value);
  const [strokeWidth, setStrokeWidth] = useState<DrawingWidth>(14);

  const addElement = (element: DrawingElement): void => {
    updateDraft({ type: 'element.add', element });
  };

  const fillDrawing = (point: DrawingPoint): void => {
    try {
      const element = createPictionaryFillElement(draft.elements, point, color);
      if (element !== null) addElement(element);
    } catch (error: unknown) {
      handleError(error, {
        label: '填充画布',
        logger: roomScreenLog,
        alertMessage: '无法填充这个区域，请稍后重试。',
      });
    }
  };

  const isReady = state.readySeats.includes(effectiveSeat);
  const readyKey = commandSubmitKey(
    PICTIONARY_ACTION_KEYS.taskReady,
    isReady ? '继续编辑' : '完成编辑',
    async (actionKey) => {
      if (!isReady && !hasPictionaryInk(snapshot().elements)) {
        showDismissAlert('画布还是空白', '请先画出内容再提交。');
        return;
      }
      await submit(
        isReady ? '继续编辑' : '完成编辑',
        createPictionaryCommand(
          state,
          { type: 'pictionary.task.ready.set', isReady: !isReady },
          effectiveSeat,
        ),
        { controlledSeat, durable: true, actionKey },
      );
    },
  );

  const previousEntry = task.previousEntry;
  if (previousEntry === null || previousEntry.kind === 'drawing') {
    throw new Error('[FAIL-FAST] Pictionary drawing task requires a text or missed context');
  }
  const canEdit = !isReady && !commands.holds('any') && !isExpired;
  const canComplete = draft.elements.length > 0 && !isExpired;
  const pendingClear = useRef<number | null>(null);
  // The global alert can outlive the keyed task, including a temporary loss of editability.
  useLayoutEffect(
    () => () => {
      const generation = pendingClear.current;
      pendingClear.current = null;
      if (generation !== null) dismissAlert(generation);
    },
    [canEdit, effectiveSeat],
  );

  const clearDrawing = (): void => {
    if (!canEdit) return;
    let generation: number | null = null;
    confirmAction({
      label: '清空画布？',
      body: '所有绘画内容都会被删除。',
      tone: 'danger',
      confirmText: '清空',
      onShown: (id) => {
        generation = id;
        pendingClear.current = id;
      },
      onConfirm: () => {
        if (generation === null || pendingClear.current !== generation) return;
        pendingClear.current = null;
        updateDraft({ type: 'drawing.clear' });
      },
    });
  };

  return (
    <RoomTaskFrame
      gameType="pictionary"
      header={
        <RoomTaskHeading
          icon={<IconBrushOutline />}
          title={previousEntry.kind === 'text' ? '把这句话画出来' : '上一棒未完成'}
          content={previousEntry.kind === 'text' ? previousEntry.text : '请自由发挥'}
        />
      }
      maxWidth={PICTIONARY_STAGE_MAX_WIDTH}
      inset="wide"
      testId={TESTIDS.pictionaryStageFrame}
      body="canvas"
      footer={
        <>
          <ReadyCountdownStatus
            isReady={isReady}
            deadlineAt={state.deadlineAt}
            waitingTitle="已提交，等待其他玩家"
            waitingTestId={TESTIDS.pictionaryReadyStatus}
          />
          <DrawingToolbar
            tool={tool}
            color={color}
            strokeWidth={strokeWidth}
            canUndo={draft.elements.length > 0}
            canRedo={draft.redoElements.length > 0}
            disabled={!canEdit}
            palette={DRAWING_PALETTE}
            widths={DRAWING_WIDTHS}
            onToolChange={setTool}
            onColorChange={(nextColor) => {
              if (isDrawingColor(nextColor)) setColor(nextColor);
            }}
            onWidthChange={(nextWidth) => {
              const width = DRAWING_WIDTHS.find((candidate) => candidate === nextWidth);
              if (width !== undefined) setStrokeWidth(width);
            }}
            onUndo={() => updateDraft({ type: 'element.undo' })}
            onRedo={() => updateDraft({ type: 'element.redo' })}
            onClear={clearDrawing}
          />
          <ReadyToggleButton
            isReady={isReady}
            submit={readyKey}
            disabled={isReady ? isExpired : !canComplete}
            data-testid={TESTIDS.pictionaryDrawingSubmitButton}
          >
            {isReady ? '继续编辑' : '完成编辑'}
          </ReadyToggleButton>
        </>
      }
    >
      <PictionaryTaskMedia>
        <PictionaryDrawingCanvas
          elements={draft.elements}
          tool={tool}
          color={color}
          strokeWidth={strokeWidth}
          isEnabled={canEdit}
          onElementChange={persistElement}
          onElementComplete={addElement}
          onFill={fillDrawing}
        />
      </PictionaryTaskMedia>
    </RoomTaskFrame>
  );
}
