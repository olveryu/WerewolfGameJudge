/**
 * useBubbleDrag - floating bubble drag gesture + position persistence
 *
 * Pointer drag past a small threshold moves the bubble and saves where it lands; a plain
 * press is a click (opens the chat). The click that ends a drag is swallowed.
 * Contains no game business logic.
 */

import { type PointerEvent, useRef, useState, useSyncExternalStore } from 'react';

import {
  getRoomActionZoneReach,
  subscribeRoomActionZoneReach,
} from '@/features/room/model/roomActionZoneReach';
import {
  type AIChatBubblePosition,
  readAIChatBubblePosition,
  writeAIChatBubblePosition,
} from '@/games/werewolf/services/aiChatBubblePositionStore';

import { type BubbleViewport, clampBubblePosition, getDefaultPosition } from './bubbleLayout';

const DRAG_THRESHOLD = 10;

/**
 * Window size whose height ignores keyboard-induced shrinking (WeChat web-view): the height
 * changes only with the width (rotation) or when it grows (keyboard dismissed).
 */
function createStableViewport() {
  let snapshot: BubbleViewport = { width: window.innerWidth, height: window.innerHeight };
  const subscribe = (onChange: () => void) => {
    const handleResize = () => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      if (width === snapshot.width && height <= snapshot.height) return;
      snapshot = { width, height };
      onChange();
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  };
  return { subscribe, getSnapshot: () => snapshot };
}

interface DragStart {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  readonly origin: AIChatBubblePosition;
}

/** The gesture handlers the floating key binds. */
export interface BubbleDragHandlers {
  readonly handlePointerDown: (event: PointerEvent<HTMLElement>) => void;
  readonly handlePointerMove: (event: PointerEvent<HTMLElement>) => void;
  readonly handlePointerUp: (event: PointerEvent<HTMLElement>) => void;
  readonly handlePointerCancel: () => void;
  /** The bubble's click: opens the chat unless the click ends a drag. */
  readonly handleClick: () => void;
}

interface UseBubbleDragReturn extends BubbleDragHandlers {
  readonly position: AIChatBubblePosition;
}

/**
 * @param onOpen callback when bubble is tapped (opens chat window)
 */
export function useBubbleDrag(onOpen: () => void, userId: string): UseBubbleDragReturn {
  const [viewportSource] = useState(createStableViewport);
  const viewport = useSyncExternalStore(viewportSource.subscribe, viewportSource.getSnapshot);
  // The saved or dragged position; null keeps the default corner. Clamped to the viewport on
  // every render, so a rotation re-clamps it.
  const [placedPosition, setPlacedPosition] = useState(() => readAIChatBubblePosition(userId));
  // The action zone comes and goes with the player's turn; the bubble steps up out of its way and
  // returns to where it was placed once the zone leaves.
  const zoneReach = useSyncExternalStore(subscribeRoomActionZoneReach, getRoomActionZoneReach);
  const position = clampBubblePosition(
    placedPosition ?? getDefaultPosition(viewport.width, viewport.height),
    viewport,
    zoneReach,
  );
  const dragStartRef = useRef<DragStart | null>(null);
  const isDraggingRef = useRef(false);
  const suppressClickRef = useRef(false);

  const handlePointerDown = (event: PointerEvent<HTMLElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const bounds = event.currentTarget.getBoundingClientRect();
    dragStartRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      origin: { x: bounds.left, y: bounds.top },
    };
    isDraggingRef.current = false;
  };

  const handlePointerMove = (event: PointerEvent<HTMLElement>) => {
    const start = dragStartRef.current;
    if (start === null || start.pointerId !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD) {
      isDraggingRef.current = true;
      setPlacedPosition(
        clampBubblePosition({ x: start.origin.x + dx, y: start.origin.y + dy }, viewport, 0),
      );
    }
  };

  const handlePointerUp = (event: PointerEvent<HTMLElement>) => {
    const start = dragStartRef.current;
    if (start === null || start.pointerId !== event.pointerId) return;
    dragStartRef.current = null;
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    suppressClickRef.current = true;
    writeAIChatBubblePosition(
      userId,
      clampBubblePosition(
        {
          x: start.origin.x + event.clientX - start.x,
          y: start.origin.y + event.clientY - start.y,
        },
        viewport,
        0,
      ),
    );
  };

  // The browser took the gesture over: the bubble stays where it was dragged, unsaved.
  const handlePointerCancel = () => {
    dragStartRef.current = null;
    isDraggingRef.current = false;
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
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleClick,
  };
}
