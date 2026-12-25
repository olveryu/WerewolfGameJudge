/**
 * useBubbleDrag - the bubble's placement: pointer drag and the saved position.
 *
 * The bubble goes wherever the user drags it (user ruling 2026-12-02): the drag, the saved spot
 * and the rendered spot all pass the one `clampToScreen` with the same bounds, and nothing else
 * in the app moves it. The viewer can also use arrow keys or placement controls.
 * A plain press opens the window; the click ending a drag is
 * swallowed. Contains no game business logic.
 */

import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react';

import {
  BUBBLE_MARGIN,
  type BubblePosition,
  clampToScreen,
  getDefaultPosition,
} from '@/features/assistant/model/bubbleLayout';
import {
  loadHiddenSeal,
  readAssistantBubblePosition,
  resetAssistantPosition,
  saveHiddenSeal,
  writeAssistantBubblePosition,
} from '@/services/assistant/assistantPositionStore';

import { useScreenBounds } from './useScreenBounds';

/** A press that moves less than this is a tap, not a drag (phone taps jitter a few px). */
const DRAG_THRESHOLD = 10;

interface DragStart {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  readonly origin: BubblePosition;
}

/** The gesture handlers the floating key binds. */
export interface BubbleDragHandlers {
  readonly isDragging: boolean;
  readonly handleKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  readonly handlePointerDown: (event: PointerEvent<HTMLElement>) => void;
  readonly handlePointerMove: (event: PointerEvent<HTMLElement>) => void;
  readonly handlePointerUp: (event: PointerEvent<HTMLElement>) => void;
  readonly handlePointerCancel: () => void;
  readonly handleLostPointerCapture: () => void;
  /** The bubble's click: opens the window unless the click ends a drag. */
  readonly handleClick: () => void;
}

interface UseBubbleDragReturn extends BubbleDragHandlers {
  readonly position: BubblePosition;
  readonly hidden: boolean;
  readonly toggleHidden: () => void;
  readonly moveTo: (side: 'left' | 'right' | 'reset') => void;
  readonly announcement: string;
}

function arrowPosition(key: string, { x, y }: BubblePosition): BubblePosition | null {
  const step = 16;
  switch (key) {
    case 'ArrowLeft':
      return { x: x - step, y };
    case 'ArrowRight':
      return { x: x + step, y };
    case 'ArrowUp':
      return { x, y: y - step };
    case 'ArrowDown':
      return { x, y: y + step };
    default:
      return null;
  }
}

/** Keep placement and visibility for the viewer independently of the current game. */
export function useBubbleDrag(onOpen: () => void, userId: string): UseBubbleDragReturn {
  const screen = useScreenBounds();
  // The saved or moved position; null keeps the default corner. Clamped to the screen on every
  // render, so a rotation re-clamps it without saving (rotating back restores the spot).
  // The read is pure (a useState initializer runs in render); a bad entry is discarded in the
  // Effect below.
  const [loaded] = useState(() => readAssistantBubblePosition(userId));
  const [placedPosition, setPlacedPosition] = useState(loaded.position);
  const [visibility] = useState(() => loadHiddenSeal(userId));
  const [hidden, setHidden] = useState(visibility.stored !== null);
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    if (loaded.discard !== null) loaded.discard();
    visibility.discard?.();
  }, [loaded, visibility]);
  const position = clampToScreen(placedPosition ?? getDefaultPosition(screen), screen);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<DragStart | null>(null);
  const isDraggingRef = useRef(false);
  const suppressClickRef = useRef(false);

  const place = (next: BubblePosition, save: boolean) => {
    const clamped = clampToScreen(next, screen);
    setPlacedPosition(clamped);
    if (save) writeAssistantBubblePosition(userId, clamped);
  };

  const endDrag = () => {
    dragStartRef.current = null;
    isDraggingRef.current = false;
    setIsDragging(false);
  };

  const handlePointerDown = (event: PointerEvent<HTMLElement>) => {
    // Only the primary button drags; a right click or a pen's barrel button does not.
    if (event.button !== 0 || dragStartRef.current !== null) return;
    suppressClickRef.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStartRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      origin: position,
    };
    isDraggingRef.current = false;
  };

  const draggedTo = (start: DragStart, event: PointerEvent<HTMLElement>): BubblePosition => ({
    x: start.origin.x + event.clientX - start.x,
    y: start.origin.y + event.clientY - start.y,
  });

  const handlePointerMove = (event: PointerEvent<HTMLElement>) => {
    const start = dragStartRef.current;
    if (start === null || start.pointerId !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (
      !isDraggingRef.current &&
      Math.abs(dx) <= DRAG_THRESHOLD &&
      Math.abs(dy) <= DRAG_THRESHOLD
    ) {
      return;
    }
    if (!isDraggingRef.current) {
      isDraggingRef.current = true;
      setIsDragging(true);
    }
    place(draggedTo(start, event), false);
  };

  const handlePointerUp = (event: PointerEvent<HTMLElement>) => {
    const start = dragStartRef.current;
    if (start === null || start.pointerId !== event.pointerId) return;
    const dragged = isDraggingRef.current;
    endDrag();
    if (!dragged) return;
    suppressClickRef.current = true;
    place(draggedTo(start, event), true);
    setAnnouncement('小助手位置已保存');
  };

  // The browser took the gesture over: the bubble stays where it was dragged, unsaved.
  const handlePointerCancel = () => {
    endDrag();
  };

  // Capture ended without a pointerup reaching the bubble (e.g. the element lost capture).
  const handleLostPointerCapture = () => {
    if (dragStartRef.current !== null) endDrag();
  };

  const handleClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    onOpen();
  };

  return {
    position,
    isDragging,
    announcement,
    hidden,
    toggleHidden: () => {
      saveHiddenSeal(userId, !hidden);
      setHidden(!hidden);
      setAnnouncement(hidden ? '已显示悬浮按钮' : '已隐藏悬浮按钮，可从房间菜单打开小助手');
    },
    moveTo: (side) => {
      if (side === 'reset') {
        resetAssistantPosition(userId);
        setPlacedPosition(null);
        setAnnouncement('小助手已复位');
      } else {
        const x = side === 'left' ? screen.safeLeft + BUBBLE_MARGIN : getDefaultPosition(screen).x;
        place({ x, y: position.y }, true);
        setAnnouncement(side === 'left' ? '小助手已移到左侧' : '小助手已移到右侧');
      }
      if (hidden) {
        saveHiddenSeal(userId, false);
        setHidden(false);
      }
    },
    handleKeyDown: (event) => {
      suppressClickRef.current = false;
      const next = arrowPosition(event.key, position);
      if (next === null) return;
      place(next, true);
      event.preventDefault();
      setAnnouncement('小助手位置已保存');
    },
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleLostPointerCapture,
    handleClick,
  };
}
