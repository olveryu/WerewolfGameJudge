/**
 * Seat entrance interplay, as in the previous room tile: the entrance plays when the seat
 * mounts, the flair and pet hide while it plays (the frame stays), they show again once it
 * completes, and it replays after `ENTRANCE_REPLAY_DELAY_MS`. An entrance whose bitmaps fail
 * leaves the seat without an entrance and the rest of the seat as it is.
 */
import { act, render, screen, waitFor } from '@testing-library/react';
import { Component, createRef, type ReactNode, Suspense } from 'react';

import { Avatar } from '@/components/avatar/Avatar';
import { RoomSeatResidents } from '@/features/room/components/RoomSeatScene';
import type { DecorationSpec } from '@/scene/decoration';
import {
  ENTRANCE_REPLAY_DELAY_MS,
  type EntranceGeometry,
  ROOM_ENTRANCE_EFFECT_SCALE,
} from '@/scene/entrance';
import type { ResidentDecorations } from '@/scene/residentDecorations';
import type { SceneStage } from '@/scene/stage';
import type { EntranceCallbacks } from '@/scene/stageEntrance';

interface FakeHandle {
  spec: DecorationSpec;
  suspended: boolean;
}

const stage = vi.hoisted(() => ({
  preparation: null as ReturnType<SceneStage['prepareEntrance']> | null,
  /** A rejected scene stage (WebGL unavailable); `null` resolves the fake stage. */
  stageFailure: null as Promise<never> | null,
  sceneError: vi.fn(),
  decorations: [] as FakeHandle[],
  entrance: null as {
    callbacks: EntranceCallbacks;
    plays: number;
    effectScale: number;
    geometry: EntranceGeometry | null;
  } | null,
}));

vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>();
  // The scene module's errors are observed; every other level still goes to the real logger.
  return {
    ...actual,
    log: {
      ...actual.log,
      extend: (module: string) =>
        module === 'Scene'
          ? { ...actual.log.extend(module), error: stage.sceneError }
          : actual.log.extend(module),
    },
  };
});

vi.mock('@/scene/sceneStagePromise', () => {
  const noImages = Promise.resolve(() => {
    throw new Error('The test entrances draw no bitmaps');
  });
  const fakeStage: Pick<SceneStage, 'mount' | 'mountEntrance' | 'prepareEntrance'> = {
    prepareEntrance: () => stage.preparation ?? noImages,
    mount: (spec) => {
      const handle: FakeHandle = { spec, suspended: false };
      stage.decorations.push(handle);
      return {
        setRect: () => {},
        setSuspended: (suspended: boolean) => {
          handle.suspended = suspended;
        },
        setOpacity: () => {},
        destroy: () => {},
      };
    },
    mountEntrance: (_spec, _images, _host, callbacks, effectScale) => {
      const entrance = {
        callbacks,
        plays: 0,
        effectScale,
        geometry: null as EntranceGeometry | null,
      };
      stage.entrance = entrance;
      return {
        setGeometry: (geometry) => {
          entrance.geometry = geometry;
        },
        play: () => {
          entrance.plays += 1;
          callbacks.onActiveChange(true);
        },
        setOpacity: () => {},
        destroy: () => {},
      };
    },
  };
  const ready = Promise.resolve(fakeStage);
  return { sceneStagePromise: () => stage.stageFailure ?? ready };
});

const residents: ResidentDecorations = {
  frameId: 'ironForge',
  flairId: 'fireRing',
  petId: 'tarot',
  entranceId: 'fadeRedEnter',
};

function suspendedIds(): Record<string, boolean> {
  return Object.fromEntries(stage.decorations.map((handle) => [handle.spec.id, handle.suspended]));
}

/** jsdom has no layout: every element's offset parent is its DOM parent. */
function stubLayout() {
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.parentElement;
  });
}

/** The room's own boundary: a seat entrance's failure must not reach it. */
class RoomBoundary extends Component<
  { readonly children: ReactNode },
  { readonly failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render(): ReactNode {
    return this.state.failed ? <p>room failed</p> : this.props.children;
  }
}

function mountSeat(picture = <span className="avatar" />) {
  const host = createRef<HTMLDivElement>();
  const tile = createRef<HTMLButtonElement>();
  const avatar = createRef<HTMLSpanElement>();
  const ghosts = createRef<HTMLSpanElement>();
  render(
    <div ref={host}>
      <button ref={tile} type="button">
        <span ref={ghosts} />
        <span ref={avatar}>{picture}</span>
      </button>
      <RoomBoundary>
        <Suspense fallback={null}>
          <RoomSeatResidents
            residents={residents}
            tileRef={tile}
            hostRef={host}
            avatarRef={avatar}
            ghostHostRef={ghosts}
            entranceEffectScale={ROOM_ENTRANCE_EFFECT_SCALE}
          />
        </Suspense>
      </RoomBoundary>
    </div>,
  );
}

describe('RoomSeatResidents entrance interplay', () => {
  beforeEach(() => {
    stage.decorations = [];
    stage.entrance = null;
    stage.preparation = null;
    stage.stageFailure = null;
    stage.sceneError.mockClear();
    stubLayout();
    return () => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    };
  });

  it('plays on mount, hides flair and pet while active, and replays after the delay', async () => {
    // An awaited act lets the suspended seat resume once its lazy specs and the stage resolve.
    await act(async () => {
      mountSeat();
    });
    await waitFor(() => expect(stage.entrance?.plays).toBe(1));
    expect(stage.entrance?.effectScale).toBe(1);
    expect(suspendedIds()).toEqual({ ironForge: false, fireRing: true, tarot: true });

    vi.useFakeTimers();
    act(() => stage.entrance?.callbacks.onActiveChange(false));
    expect(suspendedIds()).toEqual({ ironForge: false, fireRing: false, tarot: false });

    act(() => {
      vi.advanceTimersByTime(ENTRANCE_REPLAY_DELAY_MS - 1);
    });
    expect(stage.entrance?.plays).toBe(1);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(stage.entrance?.plays).toBe(2);
    expect(suspendedIds()).toEqual({ ironForge: false, fireRing: true, tarot: true });
  });

  it('covers the transparent wolf-paw fallback as its whole rounded box', async () => {
    await act(async () => {
      mountSeat(<Avatar userId="preview" avatarUrl={null} size="fill" />);
    });
    await waitFor(() => expect(stage.entrance?.geometry).not.toBeNull());
    // jsdom has no layout, so the box measures 0; what matters is its shape: a plain box with
    // no mark or image to load.
    expect(stage.entrance?.geometry?.coverage).toEqual({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      radius: 0,
    });
  });

  it('shows the seat without its entrance when the entrance bitmaps fail, and logs which one', async () => {
    const failure = new Error('Scene bitmap /assets/fade.webp failed to decode after 3 attempts');
    stage.preparation = Promise.reject(failure);
    // Marked handled until `use()` subscribes, so the runner reports no unhandled rejection.
    stage.preparation.catch(() => undefined);
    // React reports the caught error through `onCaughtError`, which logs it to the console here.
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await act(async () => {
      mountSeat();
    });
    await waitFor(() => expect(stage.sceneError).toHaveBeenCalledTimes(1));
    expect(stage.sceneError).toHaveBeenCalledWith(
      'Seat entrance failed; the seat shows no entrance',
      expect.objectContaining({
        entranceId: 'fadeRedEnter',
        componentStack: expect.stringContaining('SeatEntrance') as unknown,
      }),
      failure,
    );
    expect(stage.entrance).toBeNull();
    // Flair and pet no longer wait for an entrance that will not play.
    expect(suspendedIds()).toEqual({ ironForge: false, fireRing: false, tarot: false });
    expect(screen.queryByText('room failed')).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('fails the room, not just the entrance, when the scene stage cannot be created', async () => {
    stage.stageFailure = Promise.reject(new Error('No WebGL context could be created'));
    // Marked handled until `use()` subscribes, so the runner reports no unhandled rejection.
    stage.stageFailure.catch(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await act(async () => {
      mountSeat();
    });
    await waitFor(() => expect(screen.getByText('room failed')).toBeInTheDocument());
    // WebGL is required: the entrance boundary does not catch it, so nothing logs a skipped entrance.
    expect(stage.sceneError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
