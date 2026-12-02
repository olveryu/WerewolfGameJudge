/**
 * useBubbleDrag - the bubble's placement: pointer drag, arrow keys and the saved position.
 *
 * The bubble goes wherever the user puts it (user ruling 2026-12-02): drag, keys, the saved spot
 * and the rendered spot all pass the one `clampToScreen` with the same bounds, and nothing else
 * in the app moves it. A plain press is a click (opens the window); the click ending a drag is
 * swallowed. Contains no game business logic.
 */

import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react';

import {
  BUBBLE_MARGIN,
  type BubblePosition,
  clampToScreen,
  describeBubblePlace,
  getDefaultPosition,
} from '@/features/assistant/model/bubbleLayout';
import {
  readAssistantBubblePosition,
  writeAssistantBubblePosition,
} from '@/services/assistant/assistantPositionStore';

import { useScreenBounds } from './useScreenBounds';

/** A press that moves less than this is a tap, not a drag (phone taps jitter a few px). */
const DRAG_THRESHOLD = 10;
/** How long the screen-reader place announcement stays before it is cleared. */
const ANNOUNCEMENT_MS = 1000;

const ARROW_STEPS: Readonly<Record<string, BubblePosition>> = {
  ArrowLeft: { x: -BUBBLE_MARGIN, y: 0 },
  ArrowRight: { x: BUBBLE_MARGIN, y: 0 },
  ArrowUp: { x: 0, y: -BUBBLE_MARGIN },
  ArrowDown: { x: 0, y: BUBBLE_MARGIN },
};

interface DragStart {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  readonly origin: BubblePosition;
}

/** The gesture handlers the floating key binds. */
export interface BubbleDragHandlers {
  readonly isDragging: boolean;
  readonly handlePointerDown: (event: PointerEvent<HTMLElement>) => void;
  readonly handlePointerMove: (event: PointerEvent<HTMLElement>) => void;
  readonly handlePointerUp: (event: PointerEvent<HTMLElement>) => void;
  readonly handlePointerCancel: () => void;
  readonly handleLostPointerCapture: () => void;
  readonly handleKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  /** The bubble's click: opens the window unless the click ends a drag. */
  readonly handleClick: () => void;
}

interface UseBubbleDragReturn extends BubbleDragHandlers {
  readonly position: BubblePosition;
  /** The polite live-region text after a move, e.g.「小助手已移到左上方」; empty otherwise. */
  readonly announcement: string;
}

/**
 * @param onOpen callback when bubble is tapped (opens the window)
 */
export function useBubbleDrag(onOpen: () => void, userId: string): UseBubbleDragReturn {
  const screen = useScreenBounds();
  // The saved or moved position; null keeps the default corner. Clamped to the screen on every
  // render, so a rotation re-clamps it without saving (rotating back restores the spot).
  const [placedPosition, setPlacedPosition] = useState(() => readAssistantBubblePosition(userId));
  const position = clampToScreen(placedPosition ?? getDefaultPosition(screen), screen);
  const [isDragging, setIsDragging] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const dragStartRef = useRef<DragStart | null>(null);
  const isDraggingRef = useRef(false);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    if (announcement === '') return;
    const timer = setTimeout(() => setAnnouncement(''), ANNOUNCEMENT_MS);
    return () => clearTimeout(timer);
  }, [announcement]);

  const place = (next: BubblePosition, save: boolean) => {
    const clamped = clampToScreen(next, screen);
    setPlacedPosition(clamped);
    if (save) {
      writeAssistantBubblePosition(userId, clamped);
      setAnnouncement(`小助手已移到${describeBubblePlace(clamped, screen)}`);
    }
  };

  const endDrag = () => {
    dragStartRef.current = null;
    isDraggingRef.current = false;
    setIsDragging(false);
  };

  const handlePointerDown = (event: PointerEvent<HTMLElement>) => {
    // Only the primary button drags; a right click or a pen's barrel button does not.
    if (event.button !== 0) return;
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
  };

  // The browser took the gesture over: the bubble stays where it was dragged, unsaved.
  const handlePointerCancel = () => {
    endDrag();
  };

  // Capture ended without a pointerup reaching the bubble (e.g. the element lost capture).
  const handleLostPointerCapture = () => {
    if (dragStartRef.current !== null) endDrag();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const step = ARROW_STEPS[event.key];
    if (step === undefined) return;
    event.preventDefault();
    place({ x: position.x + step.x, y: position.y + step.y }, true);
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
    announcement,
    isDragging,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleLostPointerCapture,
    handleKeyDown,
    handleClick,
  };
}
