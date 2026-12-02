/**
 * useScreenBounds - the bubble's one bound: the stable viewport and its four safe-area insets.
 *
 * The height ignores keyboard-induced shrinking (WeChat web-view): it changes only with the width
 * (rotation) or when it grows (keyboard dismissed), so the keyboard never moves the bubble. The
 * insets are `env(safe-area-inset-*)` resolved to px through the registered `--assistant-safe-*`
 * lengths on :root (theme/tokens.css); a value that is not px is a broken token and throws.
 */

import { useState, useSyncExternalStore } from 'react';

import type { ScreenBounds } from '@/features/assistant/model/bubbleLayout';

const PX_VALUE = /^(\d+(?:\.\d+)?)px$/;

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
    width: window.innerWidth,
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
  let snapshot = readScreen(window.innerHeight);
  const subscribe = (onChange: () => void) => {
    const handleResize = () => {
      const width = window.innerWidth;
      const innerHeight = window.innerHeight;
      // Same width and a shorter window: the keyboard opened, the screen did not change.
      const height =
        width === snapshot.width && innerHeight < snapshot.height ? snapshot.height : innerHeight;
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
