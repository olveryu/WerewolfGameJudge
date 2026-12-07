/**
 * `SeatEntrance` creates a fresh stage handle whenever one of its mount inputs changes; the fresh
 * handle must receive the seat's current opacity. Before, a new effect scale re-mounted the
 * handle without re-applying the opacity, so a dimmed cell's entrance drew at full opacity.
 */
import { act, render, type RenderResult, screen } from '@testing-library/react';
import { Component, createRef, type ReactElement, type ReactNode, Suspense } from 'react';

import { loadEntranceSpec } from '@/scene/entrances/registry';
import { SeatEntrance } from '@/scene/SeatEntrance';
import type { SceneStage } from '@/scene/stage';

interface FakeHandle {
  opacity: number;
  destroyed: boolean;
}

const stage = vi.hoisted(() => ({
  entrances: [] as FakeHandle[],
  preparation: null as ReturnType<SceneStage['prepareEntrance']> | null,
  forgotten: [] as ReturnType<SceneStage['prepareEntrance']>[],
}));

vi.mock('@/scene/sceneStagePromise', () => {
  // The fake handle never draws, so no entrance bitmap is ever looked up.
  const noImages = Promise.resolve((src: string): never => {
    throw new Error(`fake stage draws no entrance image (${src})`);
  });
  const fakeStage: Pick<SceneStage, 'prepareEntrance' | 'forgetFailedEntrance' | 'mountEntrance'> =
    {
      prepareEntrance: () => stage.preparation ?? noImages,
      forgetFailedEntrance: (_spec, preparation) => {
        stage.forgotten.push(preparation);
      },
      mountEntrance: () => {
        const handle: FakeHandle = { opacity: 1, destroyed: false };
        stage.entrances.push(handle);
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

class TestErrorBoundary extends Component<
  { readonly children: ReactNode },
  { readonly error: Error | null }
> {
  state: { readonly error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    return this.state.error === null ? this.props.children : <p>{this.state.error.message}</p>;
  }
}

const refs = () => ({
  host: createRef<HTMLDivElement>(),
  tile: createRef<HTMLButtonElement>(),
  avatar: createRef<HTMLSpanElement>(),
  ghosts: createRef<HTMLSpanElement>(),
});

describe('SeatEntrance opacity across a re-mount', () => {
  beforeEach(() => {
    stage.entrances = [];
    stage.preparation = null;
    stage.forgotten = [];
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.isConnected ? this.parentElement : null;
    });
    return () => {
      vi.restoreAllMocks();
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
    // eslint-disable-next-line testing-library/no-unnecessary-act -- the sync act inside rerender leaves the use() retry unflushed; only an async act settles it.
    await act(async () => {
      view.rerender(seat(2));
    });

    expect(stage.entrances).toHaveLength(2);
    expect(live(stage.entrances)).toMatchObject({ opacity: 0.4 });
    view.unmount();
  });

  it('clears a rejected preparation before propagating it to the room error boundary', async () => {
    let rejectPreparation: (error: Error) => void = () => undefined;
    const preparation = new Promise<Awaited<ReturnType<SceneStage['prepareEntrance']>>>(
      (_resolve, reject) => {
        rejectPreparation = reject;
      },
    );
    stage.preparation = preparation;
    const error = new Error('Scene bitmap failed to decode');
    const spec = await loadEntranceSpec('fadeRedEnter');
    const r = refs();
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const view = await renderResolved(
      <TestErrorBoundary>
        <Suspense fallback={null}>
          <SeatEntrance
            spec={spec}
            tileRef={r.tile}
            hostRef={r.host}
            avatarRef={r.avatar}
            ghostHostRef={r.ghosts}
            onActiveChange={vi.fn()}
            opacity={1}
            effectScale={1}
          />
        </Suspense>
      </TestErrorBoundary>,
    );

    await act(async () => {
      rejectPreparation(error);
      await Promise.resolve();
    });

    expect(await screen.findByText(error.message)).toBeInTheDocument();
    expect(stage.forgotten).toEqual([preparation]);
    errorLog.mockRestore();
    view.unmount();
  });
});
