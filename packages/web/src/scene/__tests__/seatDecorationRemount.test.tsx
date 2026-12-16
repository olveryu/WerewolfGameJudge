/**
 * `SeatDecoration` creates fresh stage handles whenever one of its mount inputs changes; the fresh
 * handles must receive the seat's current suspension, which did not change and so re-applies only
 * because its effect is keyed on `mount`.
 */
import { act, render, type RenderResult } from '@testing-library/react';
import { createRef, type ReactElement, Suspense } from 'react';

import type { DecorationSpec } from '@/scene/decoration';
import { amberDropFlair } from '@/scene/flairs/amberDrop';
import { SeatDecoration } from '@/scene/SeatDecoration';
import type { SceneStage } from '@/scene/stage';

interface FakeHandle {
  readonly decoration: DecorationSpec;
  suspended: boolean;
  destroyed: boolean;
}

const stage = vi.hoisted(() => ({ decorations: [] as FakeHandle[] }));

vi.mock('@/scene/stage', () => {
  const fakeStage: Pick<SceneStage, 'mount'> = {
    mount: (decoration) => {
      const handle: FakeHandle = { decoration, suspended: false, destroyed: false };
      stage.decorations.push(handle);
      return {
        setRect: () => {},
        setSuspended: (suspended: boolean) => {
          handle.suspended = suspended;
        },
        destroy: () => {
          handle.destroyed = true;
        },
      };
    },
  };
  const ready = Promise.resolve(fakeStage);
  return { loadSceneStage: () => ready };
});

/** The only live handle; each test shows one decoration on one seat. */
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

describe('SeatDecoration state across a re-mount', () => {
  beforeEach(() => {
    stage.decorations = [];
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.isConnected ? this.parentElement : null;
    });
    return () => {
      vi.restoreAllMocks();
    };
  });

  it('gives the decoration re-mounted for a new decoration list the current suspension', async () => {
    const host = createRef<HTMLDivElement>();
    const tile = createRef<HTMLButtonElement>();
    // Same props each render except a fresh (equal) decoration list, which re-mounts the handles.
    const suspended: ReadonlySet<DecorationSpec> = new Set([amberDropFlair]);
    const seat = (decorations: readonly DecorationSpec[]) => (
      <div ref={host}>
        <button ref={tile} type="button" />
        <Suspense fallback={null}>
          <SeatDecoration
            decorations={decorations}
            suspended={suspended}
            tileRef={tile}
            hostRef={host}
          />
        </Suspense>
      </div>
    );
    const view = await renderResolved(seat([amberDropFlair]));
    expect(stage.decorations).toHaveLength(1);
    // eslint-disable-next-line testing-library/no-unnecessary-act -- the sync act inside rerender leaves the use() retry unflushed; only an async act settles it.
    await act(async () => {
      view.rerender(seat([amberDropFlair]));
    });

    expect(stage.decorations).toHaveLength(2);
    expect(live(stage.decorations)).toMatchObject({ suspended: true });
    view.unmount();
  });
});
