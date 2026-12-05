import { render } from '@testing-library/react';
import { createRef, type RefObject, useCallback } from 'react';

import { type SeatGeometryBinding, useSeatGeometry } from '@/scene/useSeatGeometry';

/** Observers created by the hook, so a test can deliver their callbacks by hand. */
const observers: { callback: () => void; disconnected: boolean }[] = [];

/** The seat's ResizeObserver; each test mounts one seat. */
function seatObserver(): { callback: () => void; disconnected: boolean } {
  const [observer] = observers;
  if (!observer) throw new Error('the seat created no ResizeObserver');
  return observer;
}

interface Calls {
  readonly log: string[];
  readonly align: () => void;
}

/**
 * A seat binding whose tile and host belong to its parent, as in the room, the appearance page
 * and the gacha: the refs are set by the time the binding mounts.
 */
function SeatBinding({
  calls,
  tileRef,
  hostRef,
}: {
  calls: Calls;
  tileRef: RefObject<HTMLSpanElement | null>;
  hostRef: RefObject<HTMLDivElement | null>;
}) {
  const mount = useCallback((): SeatGeometryBinding => {
    const tile = tileRef.current;
    const host = hostRef.current;
    if (!tile || !host) throw new Error('test seat is not mounted');
    calls.log.push('mount');
    return {
      elements: [tile],
      host,
      align: calls.align,
      dispose: () => {
        calls.log.push(seatObserver().disconnected ? 'dispose:after-stop' : 'dispose:live');
      },
    };
  }, [calls, tileRef, hostRef]);
  useSeatGeometry(mount);
  return null;
}

function Seat({ calls }: { calls: Calls }) {
  const tileRef = createRef<HTMLSpanElement>();
  const hostRef = createRef<HTMLDivElement>();
  return (
    <div>
      <div ref={hostRef} />
      <span ref={tileRef} />
      <SeatBinding calls={calls} tileRef={tileRef} hostRef={hostRef} />
    </div>
  );
}

describe('useSeatGeometry', () => {
  beforeEach(() => {
    observers.length = 0;
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.isConnected ? this.parentElement : null;
    });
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
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('mounts with the refs of elements its parent renders in the same commit', () => {
    const calls: Calls = { log: [], align: vi.fn() };
    const view = render(<Seat calls={calls} />);

    expect(calls.log).toEqual(['mount']);
    expect(calls.align).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it('re-aligns on each resize while the seat is rendered', () => {
    const calls: Calls = { log: [], align: vi.fn() };
    const view = render(<Seat calls={calls} />);

    seatObserver().callback();
    expect(calls.align).toHaveBeenCalledTimes(2);
    view.unmount();
  });

  it('stops watching before it disposes the handle', () => {
    const calls: Calls = { log: [], align: vi.fn() };
    const view = render(<Seat calls={calls} />);

    view.unmount();

    expect(calls.log).toEqual(['mount', 'dispose:after-stop']);
  });

  it('does not align when a resize callback is invoked for a seat already removed from the page', () => {
    const calls: Calls = { log: [], align: vi.fn() };
    const view = render(<Seat calls={calls} />);
    const late = seatObserver().callback;
    view.unmount();

    // Invoked by hand after unmount: a real observer delivers nothing once disconnected, so this
    // pins the connected-and-visible guard itself, not the race. The real gap (DOM removed, passive
    // cleanup not yet run) is pinned at the watch level by `watchSeatGeometry.test.ts`
    // ("skips a resize reported for a tile that has left the document").
    late();
    expect(calls.align).toHaveBeenCalledTimes(1);
  });
});
