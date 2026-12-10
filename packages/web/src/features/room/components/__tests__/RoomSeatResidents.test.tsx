/**
 * Seat entrance interplay, as in the previous room tile: the entrance plays when the seat
 * mounts, the flair and pet hide while it plays (the frame stays), they show again once it
 * completes, and it replays after `ENTRANCE_REPLAY_DELAY_MS`.
 */
import { act, render, waitFor } from '@testing-library/react';
import { createRef, Suspense } from 'react';

import { Avatar } from '@/components/avatar/Avatar';
import { RoomSeatResidents } from '@/features/room/components/RoomSeatScene';
import type { DecorationSpec } from '@/scene/decoration';
import {
  ENTRANCE_REPLAY_DELAY_MS,
  type EntranceGeometry,
  type EntranceImages,
  type EntranceSpec,
  ROOM_ENTRANCE_EFFECT_SCALE,
} from '@/scene/entrance';
import { loadEntranceSpec } from '@/scene/entrances/registry';
import type { ResidentDecorations } from '@/scene/residentDecorations';
import type { SceneStage } from '@/scene/stage';
import type { EntranceCallbacks } from '@/scene/stageEntrance';
import { cacheLoadByKey } from '@/utils/cacheLoad';

interface FakeHandle {
  spec: DecorationSpec;
  suspended: boolean;
}

const stage = vi.hoisted(() => ({
  decorations: [] as FakeHandle[],
  /** Every spec the seat passed to `prepareEntrance`, one per render of its entrance. */
  prepareCalls: [] as EntranceSpec[],
  /** Every spec the test's stage actually prepared (behind its per-spec cache). */
  preparedSpecs: [] as EntranceSpec[],
  /** The test's stage preparation; `beforeEach` gives every test a new stage. */
  prepare: (_spec: EntranceSpec): Promise<EntranceImages> => {
    throw new Error('The stage preparation is set in beforeEach');
  },
  entrance: null as {
    callbacks: EntranceCallbacks;
    plays: number;
    effectScale: number;
    geometry: EntranceGeometry | null;
  } | null,
}));

vi.mock('@/scene/stage', () => {
  const fakeStage: Pick<SceneStage, 'mount' | 'mountEntrance' | 'prepareEntrance'> = {
    prepareEntrance: (spec) => {
      stage.prepareCalls.push(spec);
      return stage.prepare(spec);
    },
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
  return { loadSceneStage: () => ready };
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

function mountSeat(picture = <span className="avatar" />) {
  const host = createRef<HTMLDivElement>();
  const tile = createRef<HTMLButtonElement>();
  const avatar = createRef<HTMLSpanElement>();
  const ghosts = createRef<HTMLSpanElement>();
  const seat = (opacity: number) => (
    <div ref={host}>
      <button ref={tile} type="button">
        <span ref={ghosts} />
        <span ref={avatar}>{picture}</span>
      </button>
      <Suspense fallback={null}>
        <RoomSeatResidents
          residents={residents}
          tileRef={tile}
          hostRef={host}
          avatarRef={avatar}
          ghostHostRef={ghosts}
          opacity={opacity}
          entranceEffectScale={ROOM_ENTRANCE_EFFECT_SCALE}
        />
      </Suspense>
    </div>
  );
  const { rerender } = render(seat(1));
  return { setOpacity: (opacity: number) => rerender(seat(opacity)) };
}

describe('RoomSeatResidents entrance interplay', () => {
  beforeEach(() => {
    stage.decorations = [];
    stage.prepareCalls = [];
    stage.preparedSpecs = [];
    // The production stage caches preparation per spec object, for the page's lifetime; each test
    // is a new page. The preparation is a new promise, so React has not seen it settle.
    stage.prepare = cacheLoadByKey((spec: EntranceSpec) => {
      stage.preparedSpecs.push(spec);
      return Promise.resolve<EntranceImages>(() => {
        throw new Error('The test entrances draw no bitmaps');
      });
    });
    stage.entrance = null;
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

  it("hands the stage the registry's spec again when the suspended mount retries", async () => {
    await act(async () => {
      mountSeat();
    });
    await waitFor(() => expect(stage.entrance?.plays).toBe(1));
    const spec = await loadEntranceSpec('fadeRedEnter');
    // The mount suspends on the preparation and keeps no memoized value, so the retry asks again;
    // a new spec object there would start a second preparation and suspend once more.
    expect(stage.prepareCalls.length).toBeGreaterThan(1);
    for (const passed of stage.prepareCalls) expect(passed).toBe(spec);
    expect(stage.preparedSpecs).toHaveLength(1);
    expect(stage.preparedSpecs[0]).toBe(spec);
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
});
