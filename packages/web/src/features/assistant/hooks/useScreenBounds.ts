/**
 * useScreenBounds - the bubble's one bound: the stable viewport and its four safe-area insets.
 *
 * The height ignores keyboard-induced shrinking (WeChat web-view), so the keyboard never moves the
 * bubble. A soft keyboard opens only for a focused text field, so a window that keeps its width
 * and gets shorter while one is focused keeps the previous height; any other change (a resized
 * window, a browser bar, rotation, the keyboard dismissed) is the screen itself and is taken. The
 * insets are `env(safe-area-inset-*)` resolved to px through the registered `--assistant-safe-*`
 * lengths on :root (theme/tokens.css); a value that is not px is a broken token and throws.
 */

import { useState, useSyncExternalStore } from 'react';

import type { ScreenBounds } from '@/features/assistant/model/bubbleLayout';
import { readWindowSize } from '@/theme/windowClass';

const PX_VALUE = /^(\d+(?:\.\d+)?)px$/;

/**
 * Fields that raise a soft keyboard: text areas and the text-like input types (an input without a
 * type is text). Checkboxes, radios, ranges, buttons, colour and file pickers raise none.
 */
const TEXT_ENTRY =
  'textarea, input:not([type]), input[type="text"], input[type="search"], input[type="email"], ' +
  'input[type="tel"], input[type="url"], input[type="number"], input[type="password"]';

function isTextEntryFocused(): boolean {
  const focused = document.activeElement;
  return (
    focused instanceof HTMLElement && (focused.isContentEditable || focused.matches(TEXT_ENTRY))
  );
}

function readInset(style: CSSStyleDeclaration, name: string): number {
  const value = style.getPropertyValue(name).trim();
  const match = PX_VALUE.exec(value);
  if (match === null) {
    throw new Error(`[FAIL-FAST] ${name} resolved to "${value}", not a px length`);
  }
  return Number(match[1]);
}

function readScreen(height: number): ScreenBounds {
  const style = getComputedStyle(document.documentElement);
  return {
    width: readWindowSize().width,
    height,
    safeTop: readInset(style, '--assistant-safe-top'),
    safeRight: readInset(style, '--assistant-safe-right'),
    safeBottom: readInset(style, '--assistant-safe-bottom'),
    safeLeft: readInset(style, '--assistant-safe-left'),
  };
}

function sameScreen(a: ScreenBounds, b: ScreenBounds): boolean {
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.safeTop === b.safeTop &&
    a.safeRight === b.safeRight &&
    a.safeBottom === b.safeBottom &&
    a.safeLeft === b.safeLeft
  );
}

function createScreenSource() {
  let snapshot = readScreen(readWindowSize().height);
  const subscribe = (onChange: () => void) => {
    const handleResize = () => {
      const { width, height: windowHeight } = readWindowSize();
      // Same width and a shorter window with a text field focused: the keyboard opened, the
      // screen did not change.
      const height =
        width === snapshot.width && windowHeight < snapshot.height && isTextEntryFocused()
          ? snapshot.height
          : windowHeight;
      const next = readScreen(height);
      if (sameScreen(next, snapshot)) return;
      snapshot = next;
      onChange();
    };
    // Rotation resizes the window too, so `resize` alone covers it.
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  };
  return { subscribe, getSnapshot: () => snapshot };
}

export function useScreenBounds(): ScreenBounds {
  const [source] = useState(createScreenSource);
  return useSyncExternalStore(source.subscribe, source.getSnapshot);
}
