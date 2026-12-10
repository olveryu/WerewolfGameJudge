/**
 * Seat board scene layer failure: the seats are DOM and render without the scene, so when any
 * part of the layer fails (no WebGL context, an entrance or decoration bitmap that still fails
 * after its retries) the board drops the whole layer, every seat shows without decorations, and
 * the room renders on. Each catching part logs which part it was.
 */
import type { PetId } from '@game-judge/game-engine/product/rewards';
import { logger as sentryLogger } from '@sentry/react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { Component, type ReactNode } from 'react';

import { RoomSeatBoard } from '@/features/room/components/RoomSeatBoard';
import type { RoomSeatPlayer, RoomSeatViewModel } from '@/features/room/model/RoomSeatDataSource';
import type { RoomSeatBoardModel } from '@/features/room/model/RoomShellModel';
import { displaySettings } from '@/features/settings/displaySettings';
import type { DecorationSpec } from '@/scene/decoration';
import type { SceneStage } from '@/scene/stage';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { TESTIDS } from '@/testids';
import { reactRootErrorCallbacks } from '@/utils/logger';

interface FakeDecoration {
  readonly spec: DecorationSpec;
  destroyed: boolean;
  readonly fail: (error: Error) => void;
}

const stage = vi.hoisted(() => ({
  /** A rejected scene stage (WebGL unavailable); `null` resolves the fake stage. */
  stageFailure: null as Promise<never> | null,
  /** A rejected entrance preparation (its bitmaps failed after their retries). */
  preparation: null as Promise<never> | null,
  /** A rejected seat pet spec (its builder failed), for the seat pet with this id. */
  petFailure: null as { readonly id: string; readonly promise: Promise<never> } | null,
  /** Every seat pet id whose spec the board loaded, in call order. */
  petLoads: [] as string[],
  /** Thrown by `attach` (the canvas cannot take its host) while the stage itself loads. */
  attachFailure: null as Error | null,
  attached: 0,
  decorations: [] as FakeDecoration[],
  entrances: 0,
}));

// The logger's production output is what the test reads; the root callbacks keep Sentry's real
// `reactErrorHandler`, which extends a caught error's `cause` chain on every capture.
vi.mock('@sentry/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sentry/react')>();
  return { ...actual, logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
});

vi.mock('@/scene/pets/registry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/scene/pets/registry')>();
  return {
    ...actual,
    loadPetSpec: (id: PetId) => {
      stage.petLoads.push(id);
      return stage.petFailure?.id === id ? stage.petFailure.promise : actual.loadPetSpec(id);
    },
  };
});

vi.mock('@/scene/stage', () => {
  const noImages = Promise.resolve(() => {
    throw new Error('The test entrances draw no bitmaps');
  });
  const fakeStage: Pick<
    SceneStage,
    'attach' | 'detach' | 'setFrameRate' | 'mount' | 'mountEntrance' | 'prepareEntrance'
  > = {
    attach: () => {
      if (stage.attachFailure !== null) throw stage.attachFailure;
      stage.attached += 1;
    },
    detach: () => {
      stage.attached -= 1;
    },
    setFrameRate: () => {},
    prepareEntrance: () => stage.preparation ?? noImages,
    mount: (spec, _host, onError) => {
      const decoration: FakeDecoration = { spec, destroyed: false, fail: onError };
      stage.decorations.push(decoration);
      return {
        setRect: () => {},
        setSuspended: () => {},
        setOpacity: () => {},
        destroy: () => {
          decoration.destroyed = true;
        },
      };
    },
    mountEntrance: () => {
      stage.entrances += 1;
      return {
        setGeometry: () => {},
        play: () => {},
        setOpacity: () => {},
        destroy: () => {
          stage.entrances -= 1;
        },
      };
    },
  };
  const ready = Promise.resolve(fakeStage);
  return { loadSceneStage: () => stage.stageFailure ?? ready };
});

function seat(index: number, player: Partial<RoomSeatPlayer>): RoomSeatViewModel {
  return {
    seat: index,
    player: {
      occupant: { kind: 'human', userId: `user-${index}` },
      displayName: `玩家${index + 1}`,
      isAnonymous: false,
      ...player,
    },
    isSelf: false,
    highlight: 'none',
    secondaryLabel: null,
    showReadyBadge: false,
    statusBadge: null,
    indicators: null,
    isStatusEmphasized: false,
    showLevel: false,
    decorationsEnabled: true,
  };
}

function board(seats: readonly RoomSeatViewModel[]): RoomSeatBoardModel {
  return {
    source: { count: seats.length, revision: 1, getSeat: (index) => seats[index]! },
    visuallyDisabled: false,
    onSeatPress: () => {},
    onBotSeatLongPress: null,
  };
}

/** A plain class boundary: the room's own in board tests, a route's outside the room. */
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

const SEATS = [
  seat(0, { avatarFrame: 'ironForge', seatPetId: 'tarot' }),
  seat(1, { seatAnimation: 'fadeRedEnter' }),
];

/**
 * Renders the board and lets its suspended scene parts resume once their specs and stage settle.
 */
async function mountBoard(
  options: {
    readonly withRootHandlers?: boolean;
    readonly seats?: readonly RoomSeatViewModel[];
  } = {},
) {
  let container: HTMLElement | undefined;
  // eslint-disable-next-line testing-library/no-unnecessary-act -- the sync act inside render leaves the use() retry unflushed; only an async act settles it.
  await act(async () => {
    ({ container } = render(
      <RoomBoundary>
        <RoomSeatBoard model={board(options.seats ?? SEATS)} />
      </RoomBoundary>,
      {
        wrapper: keyGroupWrapper(),
        // The app root's handler (`main.tsx`): it records the error, then Sentry extends its chain.
        ...(options.withRootHandlers === true
          ? { onCaughtError: reactRootErrorCallbacks.onCaughtError }
          : {}),
      },
    ));
  });
  if (container === undefined) throw new Error('The board did not render');
  return { container };
}

/**
 * What `HTMLImageElement.decode()` rejects with: a DOMException named `EncodingError`. Browsers
 * make DOMException an Error subclass; jsdom does not, so the test builds a named Error instead.
 */
function decodeFailure(): Error {
  return Object.assign(new Error('The source image cannot be decoded.'), { name: 'EncodingError' });
}

/** A rejection marked handled until `use()` subscribes, so the runner reports none. */
function rejected(error: Error): Promise<never> {
  const promise = Promise.reject(error);
  promise.catch(() => undefined);
  return promise;
}

const SCENE_FAILURE_LINE = '[Scene] Room scene layer failed; its decorations are hidden';

/** The attributes of each scene layer failure the logger sent to Sentry, in order. */
function sceneFailureLogs(): readonly unknown[] {
  return vi
    .mocked(sentryLogger.error)
    .mock.calls.filter(([line]) => line === SCENE_FAILURE_LINE)
    .map(([, attributes]) => attributes);
}

/** What a live `cause` chain reads now, outermost first, for the Sentry link assertions. */
function liveCauseNames(error: Error): readonly string[] {
  const names: string[] = [];
  let cause: unknown = error.cause;
  while (cause instanceof Error) {
    names.push(cause.name);
    cause = cause.cause;
  }
  return names;
}

function expectSeatsWithoutScene(container: HTMLElement) {
  expect(screen.queryByText('room failed')).not.toBeInTheDocument();
  expect(container.querySelector('.seat-scene-host')).toBeNull();
  expect(stage.attached).toBe(0);
  expect(stage.entrances).toBe(0);
  expect(stage.decorations.every((decoration) => decoration.destroyed)).toBe(true);
  for (const index of [0, 1]) {
    const tile = screen.getByTestId(TESTIDS.seatTilePressable(index));
    // The seat no longer reserves room for a frame the scene does not draw.
    expect(tile).toHaveAttribute('data-framed', 'false');
  }
  expect(screen.getByText('玩家1')).toBeInTheDocument();
  expect(screen.getByText('玩家2')).toBeInTheDocument();
}

describe('RoomSeatBoard scene layer failure', () => {
  beforeEach(() => {
    localStorage.clear();
    displaySettings.setSeatDecorationsEnabled(true);
    stage.stageFailure = null;
    stage.preparation = null;
    stage.petFailure = null;
    stage.petLoads = [];
    stage.attachFailure = null;
    stage.attached = 0;
    stage.decorations = [];
    stage.entrances = 0;
    // `write()` reads the build mode per call, so the production Sentry forwarding runs here.
    vi.stubEnv('PROD', true);
    vi.mocked(sentryLogger.error).mockClear();
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.parentElement;
    });
    // React reports each caught error through `onCaughtError`, which logs it to the console here.
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    return () => {
      consoleError.mockRestore();
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    };
  });

  it('mounts the canvas, the decorations and the entrance when every part loads', async () => {
    const { container } = await mountBoard();
    await waitFor(() => expect(stage.entrances).toBe(1));
    expect(container.querySelector('.seat-scene-host')).not.toBeNull();
    expect(stage.attached).toBe(1);
    expect(stage.decorations.map((decoration) => decoration.spec.id)).toEqual([
      'ironForge',
      'tarot',
    ]);
    expect(screen.getByTestId(TESTIDS.seatTilePressable(0))).toHaveAttribute('data-framed', 'true');
    expect(sceneFailureLogs()).toHaveLength(0);
  });

  it('drops the whole layer and keeps the room when no WebGL context can be created', async () => {
    const failure = new Error('No WebGL context could be created');
    stage.stageFailure = rejected(failure);
    const { container } = await mountBoard();
    await waitFor(() => expect(sceneFailureLogs().length).toBeGreaterThan(0));
    expectSeatsWithoutScene(container);
    // Every part that read the stage caught the same failure and says which part it was. React
    // keeps one component stack per thrown value, so `part` (not the stack) tells them apart.
    const parts = sceneFailureLogs().map((attributes) => (attributes as { part: string }).part);
    expect(new Set(parts)).toEqual(new Set(['canvas', 'seat 1', 'seat 2']));
    expect(sceneFailureLogs()).toContainEqual(
      expect.objectContaining({
        part: 'canvas',
        'exception.type': 'Error',
        'exception.message': 'No WebGL context could be created',
        'exception.stacktrace': failure.stack,
        componentStack: expect.any(String) as unknown,
      }),
    );
  });

  it('drops the whole layer when only the canvas fails and the stage itself loads', async () => {
    const failure = new Error('The scene host is already attached');
    stage.attachFailure = failure;
    const { container } = await mountBoard();
    await waitFor(() => expect(sceneFailureLogs()).toHaveLength(1));
    expectSeatsWithoutScene(container);
    expect(sceneFailureLogs()).toContainEqual(
      expect.objectContaining({ part: 'canvas', 'exception.message': failure.message }),
    );
  });

  it('drops the whole layer, not just the seat, when an entrance bitmap fails', async () => {
    const failure = new Error('Scene bitmap /assets/fade.webp failed to decode after 3 attempts', {
      cause: decodeFailure(),
    });
    stage.preparation = rejected(failure);
    const { container } = await mountBoard();
    await waitFor(() => expect(sceneFailureLogs()).toHaveLength(1));
    expectSeatsWithoutScene(container);
    expect(sceneFailureLogs()).toContainEqual(
      expect.objectContaining({
        part: 'seat 2',
        'exception.message': failure.message,
        'exception.cause': 'EncodingError: The source image cannot be decoded.',
        componentStack: expect.stringContaining('SeatEntrance') as unknown,
      }),
    );
  });

  it('still drops the layer when the failure carries a cause JSON cannot represent', async () => {
    const circular: { self?: unknown } = {};
    circular.self = circular;
    const failure = new Error('Scene bitmap /assets/fade.webp failed to decode after 3 attempts', {
      cause: circular,
    });
    stage.preparation = rejected(failure);
    const { container } = await mountBoard();
    await waitFor(() => expect(sceneFailureLogs()).toHaveLength(1));
    expectSeatsWithoutScene(container);
    expect(sceneFailureLogs()).toContainEqual(
      expect.objectContaining({ part: 'seat 2', 'exception.cause': '[object Object]' }),
    );
  });

  it('drops the whole layer once, without loading the spec again, when a seat spec fails', async () => {
    // A combination no other case shows: resident specs are cached per combination for the page.
    const failure = new Error('Seat pet spec "roulette" failed to build');
    stage.petFailure = { id: 'roulette', promise: rejected(failure) };
    const { container } = await mountBoard({
      seats: [seat(0, { seatPetId: 'roulette' }), seat(1, {})],
    });
    await waitFor(() => expect(sceneFailureLogs()).toHaveLength(1));
    expectSeatsWithoutScene(container);
    expect(sceneFailureLogs()).toContainEqual(
      expect.objectContaining({
        part: 'seat 1',
        'exception.message': failure.message,
        componentStack: expect.stringContaining('RoomSeatResidents') as unknown,
      }),
    );
    // `use()` re-rendered on the rejection and met the same settled promise, not a new attempt.
    expect(stage.petLoads).toEqual(['roulette']);
  });

  it('drops the whole layer when a mounted decoration fails to rasterise', async () => {
    const { container } = await mountBoard();
    await waitFor(() => expect(stage.decorations).toHaveLength(2));
    const failure = new Error(
      'Scene bitmap /assets/iron-forge.webp failed to decode after 3 attempts',
    );
    act(() => stage.decorations[0]!.fail(failure));
    await waitFor(() => expect(sceneFailureLogs()).toHaveLength(1));
    expectSeatsWithoutScene(container);
    expect(sceneFailureLogs()).toContainEqual(
      expect.objectContaining({
        part: 'seat 1',
        'exception.message': failure.message,
        componentStack: expect.stringContaining('SeatDecoration') as unknown,
      }),
    );
  });

  it('logs the cause chain as thrown though Sentry extends it on every catch', async () => {
    const failure = new Error('No WebGL context could be created', {
      cause: new Error('WebGL2 is disabled'),
    });
    stage.stageFailure = rejected(failure);
    const { container } = await mountBoard({ withRootHandlers: true });
    await waitFor(() => expect(sceneFailureLogs()).toHaveLength(3));
    expectSeatsWithoutScene(container);
    // Sentry appended one synthetic link per catch to the live chain.
    expect(liveCauseNames(failure)).toEqual([
      'Error',
      'React ErrorBoundary Error',
      'React ErrorBoundary Error',
      'React ErrorBoundary Error',
    ]);
    for (const attributes of sceneFailureLogs()) {
      expect(attributes).toMatchObject({ 'exception.cause': 'Error: WebGL2 is disabled' });
    }
  });

  it('logs the cause chain as thrown when a boundary outside the room caught it first', async () => {
    // The stage failure is cached for the page: a scene page outside the room (appearance,
    // settings) reaches its route boundary with the same value before the room mounts.
    const failure = new Error('No WebGL context could be created', {
      cause: new Error('WebGL2 is disabled'),
    });
    function ThrowsStageFailure(): never {
      throw failure;
    }
    const outside = render(
      <RoomBoundary>
        <ThrowsStageFailure />
      </RoomBoundary>,
      { onCaughtError: reactRootErrorCallbacks.onCaughtError },
    );
    expect(screen.getByText('room failed')).toBeInTheDocument();
    expect(liveCauseNames(failure)).toEqual(['Error', 'React ErrorBoundary Error']);
    outside.unmount();

    stage.stageFailure = rejected(failure);
    const { container } = await mountBoard({ withRootHandlers: true });
    await waitFor(() => expect(sceneFailureLogs()).toHaveLength(3));
    expectSeatsWithoutScene(container);
    for (const attributes of sceneFailureLogs()) {
      expect(attributes).toMatchObject({ 'exception.cause': 'Error: WebGL2 is disabled' });
    }
  });
});
