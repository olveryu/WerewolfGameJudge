/**
 * 画手笔画同步：整笔 300ms 批量发送 `drawguess.stroke.add`，撤销（乐观）/清屏走命令。
 *
 * 笔画命令幂等（客户端 stroke id），未送达的按序重发；服务端裁决（含拒绝）以权威快照为准。
 */

import {
  DRAWGUESS_REASONS,
  type DrawGuessStroke,
} from '@game-judge/game-engine/games/drawguess/public';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import {
  DRAWING_WIDTHS,
  type DrawingColor,
  type DrawingElement,
  type DrawingPoint,
  type DrawingWidth,
  isDrawingColor,
} from '@/features/drawing/model/drawing';
import { presentRoomCommandFailure } from '@/features/room/link/presentRoomCommandFailure';
import {
  getRoomCommandFailureReason,
  isSuccessfulRoomCommand,
} from '@/features/room/link/roomCommandResult';
import type { DrawGuessRoomSession } from '@/games/drawguess/model/DrawGuessRoomSession';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

import { createDrawGuessFillElement } from '../../services/renderDrawGuessDrawing';
import { getDrawGuessRoomCommandFailureMessage } from '../drawGuessRoomCommandFailureMessage';

const STROKE_FLUSH_MS = 300;
interface PendingStroke {
  readonly element: DrawingElement;
  readonly stroke: DrawGuessStroke;
}

function toDrawGuessWidth(value: number): DrawingWidth {
  if (value === DRAWING_WIDTHS[0] || value === DRAWING_WIDTHS[1] || value === DRAWING_WIDTHS[2])
    return value;
  throw new Error(`[FAIL-FAST] DrawGuess stroke width is invalid: ${value}`);
}

/** 权威笔画 → 本地渲染元素；损坏数据直接失败，不猜测修复。 */
export function drawGuessStrokeToElement(stroke: DrawGuessStroke): DrawingElement {
  if (!isDrawingColor(stroke.color)) {
    throw new Error('[FAIL-FAST] DrawGuess stroke color is invalid');
  }
  const width = toDrawGuessWidth(stroke.width);
  switch (stroke.kind) {
    case 'brush':
    case 'eraser':
      return {
        id: stroke.id,
        kind: stroke.kind,
        color: stroke.color,
        width,
        points: stroke.points.map((point) => ({ x: point.x, y: point.y })),
      };
    case 'line':
    case 'rectangle':
    case 'ellipse':
      return {
        id: stroke.id,
        kind: stroke.kind,
        color: stroke.color,
        width,
        start: { x: stroke.start.x, y: stroke.start.y },
        end: { x: stroke.end.x, y: stroke.end.y },
      };
    case 'fill':
      return {
        id: stroke.id,
        kind: stroke.kind,
        color: stroke.color,
        width,
        rectangles: stroke.rectangles.map((rectangle) => ({ ...rectangle })),
      };
  }
}

/** 本地元素 → 服务端笔画命令载荷。 */
function drawGuessElementToStroke(element: DrawingElement, authorSeat: number): DrawGuessStroke {
  switch (element.kind) {
    case 'brush':
    case 'eraser':
      return {
        id: element.id,
        kind: element.kind,
        color: element.color,
        width: element.width,
        points: element.points.map((point) => ({ x: point.x, y: point.y })),
        authorSeat,
      };
    case 'line':
    case 'rectangle':
    case 'ellipse':
      return {
        id: element.id,
        kind: element.kind,
        color: element.color,
        width: element.width,
        start: { x: element.start.x, y: element.start.y },
        end: { x: element.end.x, y: element.end.y },
        authorSeat,
      };
    case 'fill':
      return {
        id: element.id,
        kind: element.kind,
        color: element.color,
        width: element.width,
        rectangles: element.rectangles.map((rectangle) => ({ ...rectangle })),
        authorSeat,
      };
  }
}

export interface DrawGuessStrokeSync {
  /** 权威 + 本地待确认笔画的合并渲染列表；进行中的一笔由画布自己的覆盖层绘制。 */
  readonly elements: readonly DrawingElement[];
  /** 待发送的笔画数（断线/重试时大于 0）。 */
  readonly pendingCount: number;
  readonly onElementComplete: (element: DrawingElement) => void;
  readonly onFill: (point: DrawingPoint, color: DrawingColor) => void;
  readonly undo: () => void;
  readonly redo: () => void;
  /** 撤销和清空共用同一编辑资格，不限制继续作画。 */
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly clear: () => void;
}

interface UseDrawGuessStrokeSyncInput {
  readonly session: DrawGuessRoomSession;
  /** 当前轮权威笔画（drawing 或 roundEnd 阶段）。 */
  readonly authoritativeStrokes: readonly DrawGuessStroke[];
  readonly phaseRevision: number;
  readonly turnIndex: number;
  /** 画手的有效席位（仅用于文档说明）；非画手只读，由 canDraw 控制。 */
  readonly effectiveSeat: number | null;
  readonly controlledSeat: number | null;
  readonly canDraw: boolean;
}

/**
 * 整笔粒度同步：完成一笔即入本地待发送队列，300ms 批量发出。
 * 撤销/清屏只等待按下时已完成的笔画，后续笔画留给下一次定时发送。
 */
export function useDrawGuessStrokeSync({
  session,
  authoritativeStrokes,
  phaseRevision,
  turnIndex,
  effectiveSeat,
  controlledSeat,
  canDraw,
}: UseDrawGuessStrokeSyncInput): DrawGuessStrokeSync {
  const pendingRef = useRef(new Map<string, PendingStroke>());
  const flushingRef = useRef<Promise<boolean> | null>(null);
  const editingRef = useRef(false);
  const [editing, setEditing] = useState(false);
  const limitReported = useRef(false);
  const scope = useMemo(
    () => ({ session, phaseRevision, turnIndex, controlledSeat, effectiveSeat, canDraw }),
    [session, phaseRevision, turnIndex, controlledSeat, effectiveSeat, canDraw],
  );
  const active = useRef<typeof scope | null>(null);
  const isCurrent = useCallback(() => active.current === scope && scope.canDraw, [scope]);
  const [pendingElements, setPendingElements] = useState<readonly DrawingElement[]>([]);
  const [optimisticUndoneId, setOptimisticUndoneId] = useState<string | null>(null);
  const redoStackRef = useRef<DrawingElement[]>([]);
  const [hasRedo, setHasRedo] = useState(false);
  const [displayScope, setDisplayScope] = useState(scope);
  if (displayScope !== scope) {
    setDisplayScope(scope);
    setPendingElements([]);
    setOptimisticUndoneId(null);
    setHasRedo(false);
    setEditing(false);
  }
  useLayoutEffect(() => {
    active.current = scope;
    const pending = pendingRef.current;
    return () => {
      active.current = null;
      pending.clear();
      flushingRef.current = null;
      editingRef.current = false;
      limitReported.current = false;
      redoStackRef.current = [];
    };
  }, [scope]);

  const authoritativeIds = useMemo(
    () => new Set(authoritativeStrokes.map((stroke) => stroke.id)),
    [authoritativeStrokes],
  );

  // 已被权威快照确认的待发送笔画出队；乐观撤销在权威落地后复位。
  useEffect(() => {
    let changed = false;
    for (const id of pendingRef.current.keys()) {
      if (authoritativeIds.has(id)) {
        pendingRef.current.delete(id);
        changed = true;
      }
    }
    if (changed) setPendingElements([...pendingRef.current.values()].map((entry) => entry.element));
    if (optimisticUndoneId !== null && !authoritativeIds.has(optimisticUndoneId))
      setOptimisticUndoneId(null);
  }, [authoritativeIds, optimisticUndoneId]);

  const sendPending = useCallback(
    async (batch: ReadonlyMap<string, PendingStroke>): Promise<boolean> => {
      try {
        for (const [id, entry] of batch) {
          if (!isCurrent()) return false;
          if (pendingRef.current.get(id) !== entry) continue;
          let result;
          try {
            result = await session.dispatch(
              {
                type: 'drawguess.stroke.add',
                stroke: entry.stroke,
                phaseRevision: scope.phaseRevision,
                turnIndex: scope.turnIndex,
              },
              { controlledSeat: scope.controlledSeat, label: '同步笔画', durable: false },
            );
          } catch (error: unknown) {
            if (!isCurrent()) return false;
            // 4xx / 契约错误：服务端不会接受这一笔，重试无意义。
            pendingRef.current.delete(id);
            handleError(error, { label: '同步笔画', logger: roomScreenLog, feedback: 'toast' });
            return false;
          }
          if (!isCurrent()) return false;
          switch (result.kind) {
            case 'committed':
            case 'rejected':
              // 服务端已裁决：拒绝（笔画上限、过期等）以权威快照为准，不重试。
              pendingRef.current.delete(id);
              if (!isSuccessfulRoomCommand(result)) {
                const reason = getRoomCommandFailureReason(result);
                if (reason === DRAWGUESS_REASONS.strokeLimit) {
                  if (!limitReported.current)
                    presentRoomCommandFailure(
                      '同步笔画失败',
                      result,
                      getDrawGuessRoomCommandFailureMessage(result),
                    );
                  limitReported.current = true;
                } else {
                  roomScreenLog.warn('stroke rejected by server', { reason });
                  if (editingRef.current)
                    presentRoomCommandFailure(
                      '同步笔画失败',
                      result,
                      getDrawGuessRoomCommandFailureMessage(result),
                    );
                }
                return false;
              }
              limitReported.current = false;
              break;
            case 'undelivered':
            case 'unavailable':
            case 'cancelled':
              // 未送达：保留在队列里按序重试，下一个周期从这一笔继续。
              if (!pendingRef.current.has(id)) continue;
              roomScreenLog.warn('stroke not delivered, will retry', {
                reason: getRoomCommandFailureReason(result),
              });
              if (editingRef.current)
                presentRoomCommandFailure(
                  '笔画未同步，请稍后重试编辑',
                  result,
                  getDrawGuessRoomCommandFailureMessage(result),
                );
              return false;
          }
        }
        return true;
      } finally {
        if (isCurrent())
          setPendingElements([...pendingRef.current.values()].map((entry) => entry.element));
      }
    },
    [isCurrent, scope, session],
  );

  const flushPending = useCallback(() => {
    if (flushingRef.current) return flushingRef.current;
    if (!pendingRef.current.size) return Promise.resolve(true);
    flushingRef.current = sendPending(new Map(pendingRef.current)).finally(() => {
      if (isCurrent()) flushingRef.current = null;
    });
    return flushingRef.current;
  }, [isCurrent, sendPending]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (isCurrent() && !editingRef.current) void flushPending();
    }, STROKE_FLUSH_MS);
    return () => clearInterval(timer);
  }, [flushPending, isCurrent]);

  const enqueueStroke = useCallback(
    (element: DrawingElement): void => {
      if (effectiveSeat === null) {
        throw new Error('[FAIL-FAST] DrawGuess stroke requires an effective seat');
      }
      const stroke = drawGuessElementToStroke(element, effectiveSeat);
      pendingRef.current.set(element.id, { element, stroke });
      setPendingElements([...pendingRef.current.values()].map((entry) => entry.element));
    },
    [effectiveSeat],
  );

  const onElementComplete = useCallback(
    (element: DrawingElement): void => {
      if (!isCurrent()) return;
      // 新笔画使重做栈失效（与 Pictionary 本地 draft 语义一致）
      if (redoStackRef.current.length > 0) {
        redoStackRef.current = [];
        setHasRedo(false);
      }
      enqueueStroke(element);
    },
    [enqueueStroke, isCurrent],
  );

  const onFill = useCallback(
    (point: DrawingPoint, color: DrawingColor): void => {
      if (!isCurrent()) return;
      const currentElements = [
        ...authoritativeStrokes.map(drawGuessStrokeToElement),
        ...[...pendingRef.current.values()].map((entry) => entry.element),
      ];
      const fillElement = createDrawGuessFillElement(currentElements, point, color);
      if (fillElement !== null) {
        // 新填充使重做栈失效
        if (redoStackRef.current.length > 0) {
          redoStackRef.current = [];
          setHasRedo(false);
        }
        enqueueStroke(fillElement);
      }
    },
    [authoritativeStrokes, enqueueStroke, isCurrent],
  );

  const edit = useCallback(
    async (operation: () => Promise<void>) => {
      if (editingRef.current || !isCurrent()) return;
      // The ref guards same-tick callbacks before React disables the edit buttons.
      editingRef.current = true;
      setEditing(true);
      const boundary = new Map(pendingRef.current);
      try {
        // The timer may already own a prefix. sendPending skips those exact entries once acknowledged.
        if (flushingRef.current && !(await flushingRef.current)) return;
        if (!isCurrent() || !(await sendPending(boundary)) || !isCurrent()) return;
        await operation();
      } finally {
        if (isCurrent()) {
          editingRef.current = false;
          setEditing(false);
        }
      }
    },
    [isCurrent, sendPending],
  );

  const undo = useCallback(() => {
    // 先算出要撤销的是哪一笔（必须在 flush 清掉 pending 之前，
    // 否则 authoritativeStrokes 还没收到服务端广播，会算出空数组导致第一下没反应）
    const displayedBeforeFlush = [
      ...authoritativeStrokes.map(drawGuessStrokeToElement),
      ...[...pendingRef.current.values()].map((entry) => entry.element),
    ];
    const last = displayedBeforeFlush.at(-1);
    if (last === undefined) return;
    void edit(async () => {
      // A new stroke completed after the tap invalidates redo even if the undo is still waiting.
      setOptimisticUndoneId(last.id);
      let result;
      try {
        result = await session.dispatch(
          {
            type: 'drawguess.stroke.undo',
            phaseRevision: scope.phaseRevision,
            turnIndex: scope.turnIndex,
          },
          { controlledSeat: scope.controlledSeat, label: '撤销笔画', durable: false },
        );
      } catch (error: unknown) {
        if (!isCurrent()) return;
        setOptimisticUndoneId(null);
        handleError(error, {
          label: '撤销笔画',
          logger: roomScreenLog,
          alertMessage: '撤销失败，请重试',
        });
        return;
      }
      if (!isCurrent()) return;
      if (isSuccessfulRoomCommand(result)) {
        limitReported.current = false;
        if (!pendingRef.current.size) {
          redoStackRef.current.push(last);
          setHasRedo(true);
        }
        return;
      }
      setOptimisticUndoneId(null);
      presentRoomCommandFailure('撤销失败', result, getDrawGuessRoomCommandFailureMessage(result));
    });
  }, [authoritativeStrokes, edit, session, isCurrent, scope]);

  const redo = useCallback(() => {
    if (editingRef.current || !isCurrent()) return;
    const element = redoStackRef.current.pop();
    if (element === undefined) return;
    setHasRedo(redoStackRef.current.length > 0);
    // 重做 = 把撤销的笔画重新发一遍（新 stroke.add，复用原 ID；服务端幂等，已删的不算重复）
    enqueueStroke(element);
  }, [enqueueStroke, isCurrent]);

  const clear = useCallback(() => {
    void edit(async () => {
      // 成功时 committed 快照已先落到房间链路，画布直接以权威笔画为准。
      let result;
      try {
        result = await session.dispatch(
          {
            type: 'drawguess.stroke.clear',
            phaseRevision: scope.phaseRevision,
            turnIndex: scope.turnIndex,
          },
          { controlledSeat: scope.controlledSeat, label: '清空画布', durable: false },
        );
      } catch (error: unknown) {
        if (!isCurrent()) return;
        handleError(error, {
          label: '清空画布',
          logger: roomScreenLog,
          alertMessage: '清空失败，请重试',
        });
        return;
      }
      if (!isCurrent()) return;
      if (!isSuccessfulRoomCommand(result)) {
        presentRoomCommandFailure(
          '清空失败',
          result,
          getDrawGuessRoomCommandFailureMessage(result),
        );
      } else {
        limitReported.current = false;
        redoStackRef.current = [];
        setHasRedo(false);
      }
    });
  }, [edit, session, isCurrent, scope]);

  const elements = useMemo(() => {
    const confirmed = authoritativeStrokes
      .map(drawGuessStrokeToElement)
      .filter((element) => element.id !== optimisticUndoneId);
    return [
      ...confirmed,
      ...pendingElements.filter((element) => !authoritativeIds.has(element.id)),
    ];
  }, [authoritativeIds, authoritativeStrokes, optimisticUndoneId, pendingElements]);

  return {
    elements,
    pendingCount: pendingElements.length,
    onElementComplete,
    onFill,
    undo,
    redo,
    canUndo: canDraw && !editing && elements.length > 0,
    canRedo: canDraw && !editing && hasRedo,
    clear,
  };
}
