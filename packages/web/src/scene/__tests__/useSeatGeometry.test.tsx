import { render } from '@testing-library/react';
import { useCallback, useLayoutEffect, useRef } from 'react';

import { type SeatGeometryBinding, useSeatGeometry } from '@/scene/useSeatGeometry';

/** Observers created by the hook, so a test can deliver their callbacks by hand. */
const observers: { callback: () => void; disconnected: boolean }[] = [];

/** The seat's ResizeObserver; each test mounts one seat. */
function seatObserver(): { callback: () => void; disconnected: boolean } {
  const [observer] = observers;
  if (!observer) throw new Error('the seat created no ResizeObserver');
  return observer;
}

function laidOut(element: HTMLElement) {
  Object.defineProperty(element, 'offsetParent', { value: document.body, configurable: true });
}

interface Calls {
  readonly log: string[];
  readonly align: () => void;
}

function Seat({ calls }: { calls: Calls }) {
  const tileRef = useRef<HTMLSpanElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const mount = useCallback((): SeatGeometryBinding => {
    const tile = tileRef.current;
    const host = hostRef.current;
    if (!tile || !host) throw new Error('test seat is not mounted');
    laidOut(tile);
    laidOut(host);
    calls.log.push('mount');
    return {
      elements: [tile],
      host,
      align: calls.align,
      dispose: () => calls.log.push('dispose'),
    };
  }, [calls]);
  useSeatGeometry(mount);
  return (
    <div>
      <div ref={hostRef} />
      <span ref={tileRef} />
    </div>
  );
}

/** Records, in the layout phase of its own unmount, whether the seat's watch is still live. */
function UnmountProbe({ calls }: { calls: Calls }) {
  useLayoutEffect(
    () => () => {
      calls.log.push(observers.every((o) => o.disconnected) ? 'probe:stopped' : 'probe:live');
    },
    [calls],
  );
  return null;
}

describe('useSeatGeometry', () => {
  beforeEach(() => {
    observers.length = 0;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private readonly entry: { callback: () => void; disconnected: boolean };
        constructor(callback: () => void) {
          this.entry = { callback, disconnected: false };
          observers.push(this.entry);
        }
        observe() {}
        disconnect() {
          this.entry.disconnected = true;
        }
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('aligns once on mount and again on each resize', () => {
    const calls: Calls = { log: [], align: vi.fn() };
    const view = render(<Seat calls={calls} />);
    expect(calls.align).toHaveBeenCalledTimes(1);

    seatObserver().callback();
    expect(calls.align).toHaveBeenCalledTimes(2);

    view.unmount();
  });

  it('stops watching and disposes in the commit that removes the seat', () => {
    const calls: Calls = { log: [], align: vi.fn() };
    const view = render(
      <>
        <Seat calls={calls} />
        <UnmountProbe calls={calls} />
      </>,
    );

    view.unmount();

    expect(seatObserver().disconnected).toBe(true);
    expect(calls.log).toEqual(['mount', 'dispose', 'probe:stopped']);
  });

  it('ignores a resize the browser delivers after the seat is removed', () => {
    const calls: Calls = { log: [], align: vi.fn() };
    const view = render(<Seat calls={calls} />);
    const late = seatObserver().callback;
    view.unmount();

    // An observation queued before disconnect may still arrive: the removed tile is skipped.
    late();
    expect(calls.align).toHaveBeenCalledTimes(1);
  });
});
