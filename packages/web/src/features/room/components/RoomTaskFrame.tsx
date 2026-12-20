/**
 * Shared non-scrolling task frame for a room stage: a task with a keyboard input, or a phase
 * card without one (a waiting card).
 *
 * The heading stays pinned, the body shrinks to the space left above the on-screen keyboard,
 * and the footer stays pinned at the bottom. The frame adds no scrolling container, so focusing
 * the input never pulls the task content down; game-owned body content may still scroll
 * internally (for example Story Relay's previous-entry area).
 *
 * The keyboard inset comes from `visualViewport`: when the keyboard covers the bottom of the
 * frame, the frame pads its bottom by the covered height so the footer stays visible. Whether
 * the keyboard is open is decided here once and handed to the slots (`useRoomTaskKeyboard`).
 * Content that overflows the body is logged, never hidden.
 *
 * A canvas task (`body="canvas"`) splits in a landscape window (theme/windowClass.ts
 * `useWindowArrangement`): the canvas takes the frame's whole height on the inline-start side and
 * the heading, an optional aside and the footer stand in the side column, as the seats room does.
 */

import './RoomTaskFrame.css';

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import {
  createContext,
  type FocusEvent,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

import { isTextEntry } from '@/components/textEntry';
import { TESTIDS } from '@/testids';
import { getVisualViewport, readWindowSize, useWindowArrangement } from '@/theme/windowClass';
import { log } from '@/utils/logger';

const frameLog = log.extend('RoomTaskFrame');

interface RoomTaskFrameProps {
  /** Tags the frame's overflow logs. */
  readonly gameType: GameType;
  /** Pinned heading supplied by the game (title, timer, countdown). */
  readonly header: ReactNode;
  /** Shrinking body: task content that yields space to the keyboard first. */
  readonly children: ReactNode;
  /** Pinned footer supplied by the game (actions, composer). Null omits it. */
  readonly footer: ReactNode;
  /** Width cap (px) declared by the game. */
  readonly maxWidth: number;
  readonly testId?: string;
  /** `wide`: a wider side inset where the task's content reads as cards or text. */
  readonly inset?: 'regular' | 'wide';
  /** `canvas`: the body is a drawing canvas that takes the window's height when it splits. */
  readonly body?: 'content' | 'canvas';
  /**
   * Shown in the split side column between the heading and the footer (a guess log). Only a
   * canvas task in a split window has a side column: pass null otherwise
   * (`useRoomTaskSplit`).
   */
  readonly aside?: ReactNode;
}

/** Whether a task frame with this body splits in the current window. */
export function useRoomTaskSplit(body: 'content' | 'canvas'): boolean {
  const arrangement = useWindowArrangement();
  return body === 'canvas' && arrangement === 'split';
}

/** Returns the height (px) of `element` hidden below the visual viewport, 0 when none. */
function useKeyboardInset(element: RefObject<HTMLElement | null>): number {
  const [keyboardInset, setKeyboardInset] = useState(0);
  useEffect(() => {
    const viewport = getVisualViewport();
    const update = () => {
      const container = element.current;
      if (container === null) throw new Error('Room task viewport missing');
      const { top, height } = container.getBoundingClientRect();
      setKeyboardInset(Math.max(0, top + height - viewport.height - viewport.offsetTop));
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, [element]);
  return keyboardInset;
}

/**
 * Logs once per mounted frame and keyboard state when the body's content is taller than the
 * body: without the keyboard that is a layout defect (warn), with it the room left depends on the
 * input method (info). The body, not the game's root, is observed: a game root that shrinks with
 * the body keeps its box when its content grows, while the body's scroll height counts every
 * descendant that overflows it.
 */
function useBodyOverflowLog(
  body: RefObject<HTMLElement | null>,
  isKeyboardOpen: boolean,
  gameType: GameType,
) {
  const logged = useRef({ plain: false, keyboard: false });
  useEffect(() => {
    const element = body.current;
    if (element === null) throw new Error('[FAIL-FAST] Room task body missing');
    let frame = 0;
    const check = () => {
      frame = 0;
      const overflowPx = element.scrollHeight - element.clientHeight;
      if (overflowPx <= 0) return;
      const key = isKeyboardOpen ? 'keyboard' : 'plain';
      if (logged.current[key]) return;
      logged.current[key] = true;
      const fields = { gameType, overflowPx, viewportHeight: readWindowSize().height };
      if (isKeyboardOpen) frameLog.info('body overflow with keyboard', fields);
      else frameLog.warn('body overflow', fields);
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(check);
    };
    schedule();
    const resize = new ResizeObserver(schedule);
    resize.observe(element);
    const mutation = new MutationObserver(schedule);
    mutation.observe(element, { childList: true, subtree: true, characterData: true });
    return () => {
      resize.disconnect();
      mutation.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [body, isKeyboardOpen, gameType]);
}

/** Null outside a frame, so a reader outside one fails fast instead of reading a default. */
const RoomTaskKeyboardContext = createContext<boolean | null>(null);

/**
 * Whether the on-screen keyboard is open for this task: the visual viewport covers part of the
 * frame and focus is on a text entry inside it (a pinch zoom alone also covers the frame). Read
 * only by components rendered inside the frame's header, body or footer.
 */
export function useRoomTaskKeyboard(): boolean {
  const isKeyboardOpen = useContext(RoomTaskKeyboardContext);
  if (isKeyboardOpen === null) {
    throw new Error('[FAIL-FAST] useRoomTaskKeyboard outside RoomTaskFrame');
  }
  return isKeyboardOpen;
}

/**
 * Renders a keyboard-safe task column: header, shrinking body, footer.
 * @pre Callers keep every keyboard input in the body or footer, never inside a scrolling container.
 */
export function RoomTaskFrame({
  gameType,
  header,
  children,
  footer,
  maxWidth,
  testId,
  inset = 'regular',
  body = 'content',
  aside = null,
}: RoomTaskFrameProps) {
  const isSplit = useRoomTaskSplit(body);
  if (!isSplit && aside !== null) {
    throw new Error('[FAIL-FAST] RoomTaskFrame aside outside a split canvas task');
  }
  const viewportRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const keyboardInset = useKeyboardInset(viewportRef);
  const [hasEditableFocus, setHasEditableFocus] = useState(false);
  const isKeyboardOpen = keyboardInset > 0 && hasEditableFocus;
  useBodyOverflowLog(bodyRef, isKeyboardOpen, gameType);
  const onFocus = (event: FocusEvent<HTMLDivElement>) => {
    if (isTextEntry(event.target)) setHasEditableFocus(true);
  };
  // Focus moving straight to another text entry in the frame keeps the state: nothing flickers.
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget;
    if (!(next instanceof Element) || !event.currentTarget.contains(next) || !isTextEntry(next)) {
      setHasEditableFocus(false);
    }
  };
  return (
    <div ref={viewportRef} className="room-task-viewport">
      <div className="room-task-viewport-inner" style={{ paddingBottom: keyboardInset }}>
        <div
          className="room-task-frame"
          // Split, the canvas spans the stage: its height, not the game's width cap, sizes it.
          style={isSplit ? undefined : { maxWidth }}
          data-inset={inset}
          data-arrangement={isSplit ? 'split' : 'column'}
          data-testid={testId}
          onFocus={onFocus}
          onBlur={onBlur}
        >
          <RoomTaskKeyboardContext value={isKeyboardOpen}>
            <div className="room-task-frame-header" data-testid={TESTIDS.roomTaskFrameHeader}>
              {header}
            </div>
            <div
              ref={bodyRef}
              className="room-task-frame-body"
              data-testid={TESTIDS.roomTaskFrameBody}
            >
              {children}
            </div>
            {aside !== null && (
              <div className="room-task-frame-aside" data-testid={TESTIDS.roomTaskFrameAside}>
                {aside}
              </div>
            )}
            {footer !== null && (
              <div className="room-task-frame-footer" data-testid={TESTIDS.roomTaskFrameFooter}>
                {footer}
              </div>
            )}
          </RoomTaskKeyboardContext>
        </div>
      </div>
    </div>
  );
}
