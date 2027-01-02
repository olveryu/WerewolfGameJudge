/** Pictionary drawing task: draw the previous prompt on the shared canvas with the toolbar. */

import { useLayoutEffect, useRef, useState } from 'react';

import paint from '@/assets/journal/paint.webp';
import { InkWash } from '@/components/InkWash';
import { useKeyGroupContext } from '@/components/keyGroup';
import { DrawingFit } from '@/features/drawing/components/DrawingFit';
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
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { SubmissionControls } from '@/features/room/components/SubmissionControls';
import { confirmAction } from '@/features/room/confirm';
import { useLocalDrawing } from '@/features/room/hooks/useLocalWork';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { getPictionarySeatDisplayName } from '@/games/pictionary/model/pictionarySelectors';
import {
  createPictionaryFillElement,
  hasPictionaryInk,
} from '@/games/pictionary/services/renderPictionaryDrawing';
import { TESTIDS } from '@/testids';
import { dismissAlert } from '@/utils/alert';
import { showDismissAlert } from '@/utils/alertPresets';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

import { PICTIONARY_ACTION_KEYS } from '../pictionaryActionKeys';
import { PictionaryDrawingCanvas, type PictionaryTaskViewProps } from './PictionaryTaskLayout';

/** Draws the previous text (or a free drawing after a missed step), with explicit submission. */
export function PictionaryDrawingTask({
  inputs,
  state,
  task,
  effectiveSeat,
  scope,
  submit,
  controlledSeat,
  remainingSeconds,
}: PictionaryTaskViewProps) {
  // Editing freezes while any room command runs (the room's group, RoomShell).
  const commands = useKeyGroupContext('画画接龙画画');
  const local = useLocalDrawing(
    scope,
    effectiveSeat,
    remainingSeconds !== 0 && !state.readySeats.includes(effectiveSeat),
  );
  const { draft, updateDraft, persistElement, snapshot } = useSeatDrawingDraft(
    inputs,
    effectiveSeat,
    local,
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

  const finalizing = state.readySeats.length === state.config.numberOfPlayers;
  const editing = finalizing || !state.readySeats.includes(effectiveSeat);
  const { roundId } = state;
  if (!roundId) throw new Error('Missing drawing round');
  const ready = (value: boolean, actionKey: string | null) =>
    submit(
      value ? '完成编辑' : '继续编辑',
      { type: 'pictionary.task.ready', roundId, stepIndex: state.stepIndex, ready: value },
      { controlledSeat, actionKey },
    );
  const busy = commands.holds('any');
  const submitKey = commandSubmitKey(
    PICTIONARY_ACTION_KEYS.taskReady,
    '完成编辑',
    async (actionKey) => {
      if (!canEdit) return;
      const drawing = snapshot();
      if (!hasPictionaryInk(drawing.elements)) {
        showDismissAlert('画布还是空白', '请先画出内容再提交。');
        return;
      }
      await ready(true, actionKey);
    },
  );
  const previousEntry = task.previousEntry;
  if (previousEntry === null || previousEntry.kind === 'drawing') {
    throw new Error('[FAIL-FAST] Pictionary drawing task requires a text or missed context');
  }
  const canEdit = editing && !busy && remainingSeconds !== 0;
  const canComplete = draft.elements.length > 0;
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
          icon={<InkWash src={paint} />}
          source={
            previousEntry.kind === 'text'
              ? `第 ${state.stepIndex} 棒 · ${getPictionarySeatDisplayName(state, previousEntry.authorSeat)} 的文字`
              : undefined
          }
          title={
            previousEntry.kind === 'text'
              ? '把这句话画出来'
              : previousEntry.timedOut
                ? '上一棒未提交'
                : '上一棒未完成'
          }
          content={previousEntry.kind === 'text' ? previousEntry.text : '请自由发挥'}
        />
      }
      inset="wide"
      testId={TESTIDS.pictionaryStageFrame}
      body="canvas"
      tools={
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
      }
      footer={
        <SubmissionControls
          remainingSeconds={remainingSeconds}
          editing={editing}
          busy={busy}
          disabled={!canComplete}
          submitKey={submitKey}
          local
          finalizing={finalizing}
          editKey={commandSubmitKey('pictionary-edit', '继续编辑', (key) => ready(false, key))}
          submitTestId={TESTIDS.pictionaryDrawingSubmitButton}
          editTestId={TESTIDS.pictionaryDrawingSubmitButton}
        />
      }
    >
      <DrawingFit>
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
      </DrawingFit>
    </RoomTaskFrame>
  );
}
