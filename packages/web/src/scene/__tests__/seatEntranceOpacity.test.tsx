/**
 * `SeatEntrance` creates a fresh stage handle whenever one of its mount inputs changes; the fresh
 * handle must receive the seat's current opacity. Before, a new effect scale re-mounted the
 * handle without re-applying the opacity, so a dimmed cell's entrance drew at full opacity.
 */
import { act, render, type RenderResult } from '@testing-library/react';
import { createRef, type ReactElement, Suspense } from 'react';

import { loadEntranceSpec } from '@/scene/entrances/registry';
import { SeatEntrance } from '@/scene/SeatEntrance';
import type { SceneStage } from '@/scene/stage';

interface FakeHandle {
  opacity: number;
  suspended: boolean;
  destroyed: boolean;
}

const stage = vi.hoisted(() => ({
  decorations: [] as FakeHandle[],
  entrances: [] as FakeHandle[],
}));

vi.mock('@/scene/sceneStagePromise', () => {
  const track = (list: FakeHandle[]) => {
    const handle: FakeHandle = { opacity: 1, suspended: false, destroyed: false };
    list.push(handle);
    return handle;
  };
  const fakeStage: Pick<SceneStage, 'mount' | 'mountEntrance'> = {
    mount: () => {
      const handle = track(stage.decorations);
      return {
        setRect: () => {},
        setSuspended: (suspended: boolean) => {
          handle.suspended = suspended;
        },
        setOpacity: (opacity: number) => {
          handle.opacity = opacity;
        },
        destroy: () => {
          handle.destroyed = true;
        },
      };
    },
    mountEntrance: () => {
      const handle = track(stage.entrances);
      return {
        setGeometry: () => {},
        play: () => {},
        setOpacity: (opacity: number) => {
          handle.opacity = opacity;
        },
        destroy: () => {
          handle.destroyed = true;
        },
      };
    },
  };
  const ready = Promise.resolve(fakeStage);
  return { sceneStagePromise: () => ready };
});

/** The only live handle; each test shows one seat. */
function live(handles: readonly FakeHandle[]): FakeHandle {
  const alive = handles.filter((handle) => !handle.destroyed);
  const [handle] = alive;
  if (alive.length !== 1 || !handle)
    throw new Error(`expected one live handle, got ${alive.length}`);
  return handle;
}

/** Renders inside an awaited `act`, so the seat resumes once the stage promise resolves. */
async function renderResolved(ui: ReactElement): Promise<RenderResult> {
  let view: RenderResult | undefined;
  // eslint-disable-next-line testing-library/no-unnecessary-act -- the sync act inside render leaves the use() retry unflushed; only an async act settles it.
  await act(async () => {
    view = render(ui);
  });
  if (!view) throw new Error('render did not run');
  return view;
}

const refs = () => ({
  host: createRef<HTMLDivElement>(),
  tile: createRef<HTMLButtonElement>(),
  avatar: createRef<HTMLSpanElement>(),
  ghosts: createRef<HTMLSpanElement>(),
});

describe('seat scene handle state across a re-mount', () => {
  beforeEach(() => {
    stage.decorations = [];
    stage.entrances = [];
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.isConnected ? this.parentElement : null;
    });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    return () => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    };
  });

  it('gives the entrance re-mounted for a new effect scale the current opacity', async () => {
    const spec = await loadEntranceSpec('fadeRedEnter');
    const onActiveChange = vi.fn();
    const r = refs();
    const seat = (effectScale: number) => (
      <div ref={r.host}>
        <button ref={r.tile} type="button">
          <span ref={r.ghosts} />
          <span ref={r.avatar}>
            <span className="avatar" />
          </span>
        </button>
        <Suspense fallback={null}>
          <SeatEntrance
            spec={spec}
            tileRef={r.tile}
            hostRef={r.host}
            avatarRef={r.avatar}
            ghostHostRef={r.ghosts}
            onActiveChange={onActiveChange}
            opacity={0.4}
            effectScale={effectScale}
          />
        </Suspense>
      </div>
    );
    const view = await renderResolved(seat(1));
    expect(stage.entrances).toHaveLength(1);
    // eslint-disable-next-line testing-library/no-unnecessary-act -- the sync act inside render leaves the use() retry unflushed; only an async act settles it.
    await act(async () => {
      view.rerender(seat(2));
    });

    expect(stage.entrances).toHaveLength(2);
    expect(live(stage.entrances)).toMatchObject({ opacity: 0.4 });
    view.unmount();
  });
});
