/**
 * A landed card's tilt: a finger or mouse dragged across the card turns it up to
 * `MAX_TILT_DEG` towards the pointer and moves its light with it; on release it springs back. The
 * one implementation, writing only custom properties the card's CSS reads: `--rx`/`--ry` (degrees, unitless),
 * `--px`/`--py` (pointer, 0–100), `--hyp` (0 resting, 1 held) and `--lift`.
 */
import type { PointerEvent } from 'react';

const MAX_TILT_DEG = 15;
const HELD_LIFT = 1.04;

function tiltTo(card: HTMLElement, px: number, py: number, held: boolean): void {
  card.style.setProperty('--ry', ((px - 0.5) * 2 * MAX_TILT_DEG).toFixed(2));
  card.style.setProperty('--rx', ((0.5 - py) * 2 * MAX_TILT_DEG).toFixed(2));
  card.style.setProperty('--px', (px * 100).toFixed(1));
  card.style.setProperty('--py', (py * 100).toFixed(1));
  card.style.setProperty('--hyp', held ? '1' : '0');
  card.style.setProperty('--lift', held ? String(HELD_LIFT) : '1');
}

function follow(card: HTMLElement, event: PointerEvent<HTMLElement>): void {
  const box = card.getBoundingClientRect();
  const px = Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1);
  const py = Math.min(Math.max((event.clientY - box.top) / box.height, 0), 1);
  tiltTo(card, px, py, true);
}

/** Pointer handlers for a card; `enabled` is false until the card has landed. */
export function useCardTilt(enabled: boolean) {
  const release = (card: HTMLElement): void => {
    if (card.dataset['dragging'] !== 'true') return;
    card.dataset['dragging'] = 'false';
    tiltTo(card, 0.5, 0.5, false);
  };
  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (!enabled || event.button !== 0) return;
      const card = event.currentTarget;
      card.setPointerCapture(event.pointerId);
      card.dataset['dragging'] = 'true';
      follow(card, event);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (event.currentTarget.dataset['dragging'] === 'true') follow(event.currentTarget, event);
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => release(event.currentTarget),
    onPointerCancel: (event: PointerEvent<HTMLElement>) => release(event.currentTarget),
  };
}
