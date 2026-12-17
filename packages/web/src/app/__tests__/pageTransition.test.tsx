/**
 * The page push (docs/DESIGN.md「Page changes」) over a real data router: `createMemoryRouter` and
 * the subscription the app registers (`recordPageTransitions`), with React's `addTransitionType`
 * and the focus module mocked, so each navigation shows what it queued and asked for.
 *
 * Only a PUSH to another page, between two pages that animate, with the page frame mounted, records
 * the forward entry and queues the 'page-forward' type; only a PUSH commit of that very entry may
 * animate (`pageUpdateFor`), and only that entry's record pins the leaving page (`pinLeavingPage`).
 */
import { act, render, screen, waitFor } from '@testing-library/react';
import type { ViewTransitionInstance } from 'react';
import {
  createMemoryRouter,
  type DataRouter,
  NavigationType,
  Outlet,
  type RouteObject,
  type RouterNavigateOptions,
  RouterProvider,
  type To,
  useMatches,
  useRouteError,
} from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { gamePickerPath, gamePickerTierPath } from '@/features/navigation/model/gamePaths';

/** One set of doubles across vi.resetModules: every fresh module instance gets the same ones. */
const mocks = vi.hoisted(() => ({
  addTransitionType: vi.fn(),
  forgetStepTriggers: vi.fn(),
  rememberStepTrigger: vi.fn(),
  requestPageFocus: vi.fn(),
  stopTrackingStepOpeners: vi.fn(),
  trackStepOpeners: vi.fn(),
}));

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  addTransitionType: mocks.addTransitionType,
}));

vi.mock('@/features/navigation/pageFocus', () => ({
  forgetStepTriggers: mocks.forgetStepTriggers,
  rememberStepTrigger: mocks.rememberStepTrigger,
  requestPageFocus: mocks.requestPageFocus,
  trackStepOpeners: mocks.trackStepOpeners,
}));

/** The module under test, fresh for every test (its forward record is module state). */
async function load() {
  const pageTransition = await import('@/app/pageTransition');
  const { debugLogStore } = await import('@/utils/debugLogStore');
  return {
    ...pageTransition,
    addTransitionType: mocks.addTransitionType,
    focus: {
      forgetStepTriggers: mocks.forgetStepTriggers,
      rememberStepTrigger: mocks.rememberStepTrigger,
      requestPageFocus: mocks.requestPageFocus,
    },
    addLog: vi.spyOn(debugLogStore, 'addLog'),
  };
}

type Loaded = Awaited<ReturnType<typeof load>>;

/** The app's route shapes: plain pages, a ?step= stack, a room that never pushes and its sub-page. */
const ROUTES: RouteObject[] = [
  {
    id: 'root',
    path: '/',
    element: <Outlet />,
    children: [
      { id: 'home', index: true },
      { id: 'games', path: 'games' },
      { id: 'games-tier', path: 'games/:tier' },
      { id: 'settings', path: 'settings' },
      { id: 'config', path: 'config', handle: { page: { stackParam: 'step' } } },
      {
        id: 'room',
        path: 'room',
        handle: { page: { transition: 'none', title: false } },
        children: [
          { id: 'room-board', index: true },
          { id: 'room-settings', path: 'settings' },
        ],
      },
      { id: 'bench', path: 'bench', handle: { page: { title: false } } },
    ],
  },
];

let t: Loaded;
let unsubscribe: (() => void) | undefined;
let frame: HTMLDivElement;

beforeEach(async () => {
  vi.resetModules();
  mocks.trackStepOpeners.mockReturnValue(mocks.stopTrackingStepOpeners);
  t = await load();
  frame = document.createElement('div');
  document.body.append(frame);
  t.pageFrame.current = frame;
});

afterEach(() => {
  unsubscribe?.();
  unsubscribe = undefined;
  frame.remove();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

function routerAt(path: string, routes: RouteObject[] = ROUTES): DataRouter {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  unsubscribe = t.recordPageTransitions(router);
  return router;
}

/** After a navigation: the microtask the subscription queues the type in has run. */
/** Navigates to a path, or by a history delta (a POP), then lets the router's subscribers run. */
async function go(router: DataRouter, to: To | number, options?: RouterNavigateOptions) {
  await (typeof to === 'number' ? router.navigate(to) : router.navigate(to, options));
  await Promise.resolve();
}

const key = (router: DataRouter): string => router.state.location.key;
const queued = (): unknown[][] => t.addTransitionType.mock.calls;
const errorLines = (): string[] =>
  t.addLog.mock.calls.flatMap(([line, level]) =>
    level === 'error' && line.includes('[PageTransition]') ? [line] : [],
  );
const PAGE_UPDATE = { 'page-forward': 'page-forward', default: 'none' };

/** A box at viewport top `top` (only `top` is read). */
const rectAt = (top: number): DOMRect => ({
  top,
  bottom: top,
  left: 0,
  right: 0,
  x: 0,
  y: top,
  width: 0,
  height: 0,
  toJSON: () => ({}),
});

function fakeInstance(): { instance: ViewTransitionInstance; animate: ReturnType<typeof vi.fn> } {
  const cancel = vi.fn();
  const animate = vi.fn(() => ({ cancel }));
  // A test double: only `old.animate` is read.
  const instance = { old: { animate } } as unknown as ViewTransitionInstance;
  return { instance, animate };
}

describe('the subscription', () => {
  it('records a PUSH to another page and queues the page-forward type once', async () => {
    const router = routerAt('/');
    await go(router, '/settings');
    expect(queued()).toEqual([['page-forward']]);
    expect(t.pageUpdateFor(key(router), NavigationType.Push)).toEqual(PAGE_UPDATE);
  });

  it('records a ?step= PUSH on a stacked page', async () => {
    const router = routerAt('/config');
    await go(router, '/config?step=BoardPicker');
    expect(queued()).toEqual([['page-forward']]);
    expect(t.pageUpdateFor(key(router), NavigationType.Push)).toEqual(PAGE_UPDATE);
  });

  it("pushes from the game picker's entry page to a tier's shelf, and its back does not animate", async () => {
    const router = routerAt(gamePickerPath('create'));
    const entryKey = key(router);
    await go(router, gamePickerTierPath('create', 'mini'));
    expect(queued()).toEqual([['page-forward']]);
    expect(t.pageUpdateFor(key(router), NavigationType.Push)).toEqual(PAGE_UPDATE);
    t.addTransitionType.mockClear();
    await go(router, -1);
    expect(key(router)).toBe(entryKey);
    expect(queued()).toEqual([]);
    expect(t.pageUpdateFor(entryKey, NavigationType.Pop)).toBe('none');
  });

  it.each<{
    name: string;
    from: string;
    run: (router: DataRouter) => Promise<void>;
  }>([
    { name: 'a REPLACE', from: '/', run: (r) => go(r, '/settings', { replace: true }) },
    {
      name: 'a POP',
      from: '/',
      run: async (r) => {
        await go(r, '/settings');
        t.addTransitionType.mockClear();
        await go(r, -1);
      },
    },
    { name: 'a flushSync PUSH', from: '/', run: (r) => go(r, '/settings', { flushSync: true }) },
    { name: 'a PUSH into a page that never pushes', from: '/', run: (r) => go(r, '/room') },
    { name: 'a PUSH out of a page that never pushes', from: '/room', run: (r) => go(r, '/games') },
    {
      name: 'a PUSH to a sub-page under a route that never pushes',
      from: '/room',
      run: (r) => go(r, '/room/settings'),
    },
    {
      name: 'a PUSH that keeps the page (search change)',
      from: '/games',
      run: (r) => go(r, '/games?purpose=guide'),
    },
    {
      name: 'a PUSH with no page frame (WeChat login entry, error page)',
      from: '/',
      run: (r) => {
        t.pageFrame.current = null;
        return go(r, '/settings');
      },
    },
  ])('$name records nothing and queues no type', async ({ from, run }) => {
    const router = routerAt(from);
    await run(router);
    expect(queued()).toEqual([]);
    // No record for this entry, whatever the commit's navigation type.
    expect(t.pageUpdateFor(key(router), NavigationType.Push)).toBe('none');
    t.pageFrame.current = frame;
    expect(t.pinLeavingPage(fakeInstance().instance, key(router))).toBeUndefined();
    expect(errorLines()).toHaveLength(1);
  });

  it('asks for focus on every page change with the new page and whether it has a title', async () => {
    const router = routerAt('/');
    await go(router, '/settings');
    expect(t.focus.requestPageFocus).toHaveBeenLastCalledWith('settings', true, undefined);
    await go(router, '/bench');
    expect(t.focus.requestPageFocus).toHaveBeenLastCalledWith('bench', false, undefined);
    // An ancestor's `title: false` holds for its leaf.
    await go(router, '/room/settings');
    expect(t.focus.requestPageFocus).toHaveBeenLastCalledWith('room-settings', false, undefined);
    await go(router, '/config?step=Rules');
    expect(t.focus.requestPageFocus).toHaveBeenLastCalledWith('config?step=Rules', true, undefined);
    const stepKey = key(router);
    await go(router, -1);
    await go(router, 1);
    expect(t.focus.requestPageFocus).toHaveBeenLastCalledWith('config?step=Rules', true, stepKey);
    expect(t.focus.requestPageFocus).toHaveBeenCalledTimes(6);
  });

  it('asks for no focus when the page stays the same', async () => {
    const router = routerAt('/games');
    await go(router, '/games?purpose=guide');
    expect(t.focus.requestPageFocus).not.toHaveBeenCalled();
  });

  it('listens for step openers while subscribed, and stops with the cleanup', () => {
    const router = createMemoryRouter(ROUTES, { initialEntries: ['/'] });
    const stop = t.recordPageTransitions(router);
    expect(mocks.trackStepOpeners).toHaveBeenCalledExactlyOnceWith(document);
    expect(mocks.stopTrackingStepOpeners).not.toHaveBeenCalled();
    stop();
    expect(mocks.stopTrackingStepOpeners).toHaveBeenCalledOnce();
  });

  it('remembers the opener on a ?step= push and forgets every opener on leaving the route', async () => {
    const router = routerAt('/config');
    const configKey = key(router);
    await go(router, '/config?step=BoardPicker');
    expect(t.focus.rememberStepTrigger).toHaveBeenCalledExactlyOnceWith(configKey);
    expect(t.focus.forgetStepTriggers).not.toHaveBeenCalled();
    await go(router, '/settings');
    expect(t.focus.forgetStepTriggers).toHaveBeenCalledOnce();
    expect(t.focus.rememberStepTrigger).toHaveBeenCalledOnce();
  });
});

describe('pageUpdateFor', () => {
  it('lets only a PUSH commit of the recorded entry animate', async () => {
    const router = routerAt('/');
    const homeKey = key(router);
    expect(t.pageUpdateFor(homeKey, NavigationType.Push)).toBe('none');
    await go(router, '/settings');
    const settingsKey = key(router);
    expect.soft(t.pageUpdateFor(settingsKey, NavigationType.Push)).toEqual(PAGE_UPDATE);
    expect.soft(t.pageUpdateFor(settingsKey, NavigationType.Pop)).toBe('none');
    expect.soft(t.pageUpdateFor(settingsKey, NavigationType.Replace)).toBe('none');
    expect.soft(t.pageUpdateFor(homeKey, NavigationType.Push)).toBe('none');
  });

  it('gives a type left over by a superseded push to no later commit', async () => {
    // The forward commit's type stays on the root when a back press supersedes it; whatever
    // transition claims it later (a REPLACE into a room, a search change) shows another entry.
    const router = routerAt('/');
    await go(router, '/settings');
    const recorded = key(router);
    await go(router, -1);
    await go(router, '/room', { replace: true });
    expect(key(router)).not.toBe(recorded);
    expect(t.pageUpdateFor(key(router), NavigationType.Replace)).toBe('none');
    expect(t.pageUpdateFor(key(router), NavigationType.Push)).toBe('none');
  });
});

describe('pinLeavingPage', () => {
  it('pins the old image where the user saw the leaving page, once', async () => {
    const router = routerAt('/');
    const box = vi.spyOn(frame, 'getBoundingClientRect');
    box.mockReturnValue(rectAt(-40));
    await go(router, '/settings');
    // The new page's frame commits at the top; the old page was scrolled 40px up.
    box.mockReturnValue(rectAt(0));
    const { instance, animate } = fakeInstance();
    const unpin = t.pinLeavingPage(instance, key(router));
    expect(animate).toHaveBeenCalledExactlyOnceWith(
      { transform: ['translateY(-40px)', 'translateY(-40px)'] },
      { duration: 0, fill: 'forwards' },
    );
    expect(errorLines()).toEqual([]);
    expect(unpin).toBeTypeOf('function');
    const pin = animate.mock.results[0]?.value as { cancel: ReturnType<typeof vi.fn> };
    unpin?.();
    expect(pin.cancel).toHaveBeenCalledOnce();
    // The record is taken: the entry does not animate again and a second pin has no record.
    expect(t.pageUpdateFor(key(router), NavigationType.Push)).toBe('none');
    expect(t.pinLeavingPage(fakeInstance().instance, key(router))).toBeUndefined();
    expect(errorLines()).toHaveLength(1);
  });

  it('logs an error and runs the push unpinned for another entry, without throwing', async () => {
    const router = routerAt('/');
    await go(router, '/settings');
    const { instance, animate } = fakeInstance();
    expect(t.pinLeavingPage(instance, 'another-entry')).toBeUndefined();
    expect(animate).not.toHaveBeenCalled();
    const [line] = errorLines();
    expect(line).toContain("page-forward update without this entry's forward record");
    expect(line).toContain('"locationKey":"another-entry"');
    expect(line).toContain(`"recordKey":"${key(router)}"`);
    // The record still belongs to its entry.
    expect(t.pageUpdateFor(key(router), NavigationType.Push)).toEqual(PAGE_UPDATE);
  });

  it('logs an error when the page frame is gone', async () => {
    const router = routerAt('/');
    await go(router, '/settings');
    t.pageFrame.current = null;
    const { instance, animate } = fakeInstance();
    expect(t.pinLeavingPage(instance, key(router))).toBeUndefined();
    expect(animate).not.toHaveBeenCalled();
    expect(errorLines()[0]).toContain('"frameMounted":false');
  });
});

describe('the route table read at startup', () => {
  it.each([
    ['an unknown transition', { page: { transition: 'fade' } }],
    ['an unknown page key', { page: { titel: false } }],
    ['a handle key beside page', { page: {}, crumb: 'x' }],
  ])('throws on %s, nested routes included', (_name, handle) => {
    const routes: RouteObject[] = [
      { id: 'root', path: '/', children: [{ id: 'leaf', path: 'leaf', handle }] },
    ];
    expect(() => routerAt('/', routes)).toThrow();
  });

  it('throws on a route it did not read', () => {
    routerAt('/');
    const other = createMemoryRouter([
      { id: 'elsewhere', path: '/', element: <Probe />, errorElement: <ErrorText /> },
    ]);
    render(<RouterProvider router={other} />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'route elsewhere is not in the route table read at startup',
    );
  });
});

/** What the page frame's host reads: the hook's answer for the matches on screen. */
function Probe() {
  const leaf = useMatches().at(-1)?.id;
  return <output data-leaf={leaf} data-animates={String(t.usePageAnimates())} />;
}

function ErrorText() {
  const error = useRouteError();
  return <p role="alert">{error instanceof Error ? error.message : 'not an error'}</p>;
}

describe('one rule for whether a page pushes', () => {
  /** ROUTES with the probe rendered on every leaf, so the hook reads the same matches. */
  const probed = (routes: readonly RouteObject[]): RouteObject[] =>
    routes.map((route) =>
      route.children === undefined
        ? { ...route, element: <Probe /> }
        : { ...route, element: <Outlet />, children: probed(route.children) },
    );

  it.each([
    ['/', 'home', true],
    ['/games', 'games', true],
    ['/config?step=BoardPicker', 'config', true],
    ['/bench', 'bench', true],
    ['/room', 'room-board', false],
    ['/room/settings', 'room-settings', false],
  ])('%s: usePageAnimates and the subscription agree (%s, %s)', async (path, leaf, animates) => {
    const router = routerAt('/settings', probed(ROUTES));
    render(<RouterProvider router={router} />);
    await act(() => go(router, path));
    expect(queued().length > 0).toBe(animates);
    await waitFor(() => expect(screen.getByRole('status')).toHaveAttribute('data-leaf', leaf));
    expect(screen.getByRole('status')).toHaveAttribute('data-animates', String(animates));
  });
});
