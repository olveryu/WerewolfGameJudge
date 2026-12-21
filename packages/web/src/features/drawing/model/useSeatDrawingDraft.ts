import { useLayoutEffect, useState, useSyncExternalStore } from 'react';

import {
  type DrawingDraft,
  type DrawingDraftAction,
  type DrawingElement,
  EMPTY_DRAWING_DRAFT,
  reduceDrawingDraft,
} from './drawing';

export type DrawingTaskInput = string | DrawingDraft;

export class SeatDrawing {
  #draft = EMPTY_DRAWING_DRAFT;
  #active: DrawingElement | null = null;
  readonly #listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly committed = () => this.#draft;

  get hasInput() {
    return this.#active !== null || this.#draft.elements.length > 0;
  }

  // Pointer moves only replace the overlay. Materialize it once at a delivery or seat boundary.
  readonly snapshot = () =>
    this.#active === null
      ? this.#draft
      : reduceDrawingDraft(this.#draft, { type: 'element.add', element: this.#active });

  preview(element: DrawingElement) {
    this.#active = element;
  }

  finish() {
    if (this.#active) this.apply({ type: 'element.add', element: this.#active });
  }

  apply(action: DrawingDraftAction) {
    this.#active = null;
    this.#draft = reduceDrawingDraft(this.#draft, action);
    for (const listener of this.#listeners) listener();
  }
}

export function useSeatDrawingDraft<T extends number | null>(
  inputs: {
    get(seat: T): string | SeatDrawing | undefined;
    set(seat: T, value: SeatDrawing): void;
  },
  seat: T,
) {
  const [drawing] = useState(() => {
    const input = inputs.get(seat);
    if (typeof input === 'string') throw new Error('[FAIL-FAST] Expected drawing input');
    return input ?? new SeatDrawing();
  });
  const draft = useSyncExternalStore(drawing.subscribe, drawing.committed);
  useLayoutEffect(() => () => drawing.finish(), [drawing]);

  const updateDraft = (action: DrawingDraftAction): void => {
    drawing.apply(action);
    inputs.set(seat, drawing);
  };

  const persistElement = (element: DrawingElement): void => {
    const first = !drawing.hasInput;
    drawing.preview(element);
    if (first) inputs.set(seat, drawing);
  };

  return { draft, updateDraft, persistElement, snapshot: drawing.snapshot };
}
