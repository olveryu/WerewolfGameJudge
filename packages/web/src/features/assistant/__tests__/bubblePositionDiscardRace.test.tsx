/**
 * A drag that ends before the mount Effect runs keeps its saved spot (QA-5 D-NIT-1).
 *
 * The saved spot is read in render and a corrupt entry is discarded in the mount Effect
 * (discardableEntry.ts), while a drag saves its spot in the pointerup handler. Before React has
 * flushed the mount Effect (a busy main thread on a low-end phone queues the input first), the
 * pointerup write lands first. The discard is a compare-and-delete: the key no longer holds the
 * corrupt string it read, the new spot has replaced it, so the discard removes nothing and logs
 * nothing.
 *
 * The window is only reachable outside `act` (which flushes Effects with the render), so this
 * renders with a bare root and waits for the commit alone, then asserts that the Effect has not
 * run yet before dragging.
 */
import { createRoot } from 'react-dom/client';

import { useBubbleDrag } from '@/features/assistant/hooks/useBubbleDrag';
import { storage } from '@/platform/storage/localStorage';
import { readAssistantBubblePosition } from '@/services/assistant/assistantPositionStore';

const USER = 'user-1';
const KEY = `@assistant:bubble-position:${USER}`;
const CORRUPT = '{"version":1,"x":';
const TEST_ID = 'bubble';

function Bubble() {
  const drag = useBubbleDrag(() => {}, USER);
  return (
    <div
      data-testid={TEST_ID}
      onPointerDown={drag.handlePointerDown}
      onPointerMove={drag.handlePointerMove}
      onPointerUp={drag.handlePointerUp}
    />
  );
}

function pointer(type: string, x: number, y: number): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  return event;
}

/** Resolves once the root commits the bubble, before React flushes the mount Effect. */
function committed(host: HTMLElement): Promise<HTMLElement> {
  return new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      const element = host.querySelector<HTMLElement>(`[data-testid="${TEST_ID}"]`);
      if (element === null) return;
      observer.disconnect();
      resolve(element);
    });
    observer.observe(host, { childList: true, subtree: true });
  });
}

const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };

describe('bubble position discard race', () => {
  let previousActEnvironment: boolean | undefined;

  beforeEach(() => {
    previousActEnvironment = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
  });

  afterEach(() => {
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    storage.remove(KEY);
  });

  it('keeps a spot saved before the mount Effect discards the corrupt entry', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    storage.set(KEY, CORRUPT);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const element = committed(host);
    root.render(<Bubble />);
    const bubble = await element;
    bubble.setPointerCapture = () => {};

    // The window under test: committed, mount Effect not yet run.
    expect(storage.getString(KEY)).toBe(CORRUPT);
    expect(errorSpy).not.toHaveBeenCalled();

    bubble.dispatchEvent(pointer('pointerdown', 100, 100));
    bubble.dispatchEvent(pointer('pointermove', 150, 150));
    bubble.dispatchEvent(pointer('pointerup', 150, 150));
    const saved = readAssistantBubblePosition(USER).position;
    expect(saved).not.toBeNull();

    // Let the scheduler flush the mount Effect.
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(readAssistantBubblePosition(USER)).toEqual({ position: saved, discard: null });
    expect(errorSpy).not.toHaveBeenCalled();

    root.unmount();
    host.remove();
    errorSpy.mockRestore();
  });
});
