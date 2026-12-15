/**
 * Page focus over a real data router (docs/DESIGN.md「动效」): `createMemoryRouter`, the same
 * subscription the app registers (`recordPageTransitions`), the app frame's commit hook
 * (`claimMountedPageTitle` on every location key) and the real `ScreenHeader` title. The pages
 * are stand-ins: the real signed-in pages draw the Pixi avatar scene, which needs WebGL (jsdom has
 * none); the real pages run in a browser.
 *
 * iOS Safari and the WeChat web view do not focus a tapped button. The step-trigger cases blur the
 * current focus and dispatch a click that gives no focus, so they pass only if the opener is taken
 * from the click itself, never from `document.activeElement`.
 */
import { act, render, screen, waitFor } from '@testing-library/react';
import { lazy, Suspense, useLayoutEffect, useState } from 'react';
import {
  createMemoryRouter,
  type DataRouter,
  Outlet,
  RouterProvider,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

import { recordPageTransitions } from '@/app/pageTransition';
import { AppToaster, discardQueuedArrivals, toast } from '@/components/AppToaster';
import { Button } from '@/components/Button';
import { ScreenHeader } from '@/components/ScreenHeader';
import { RequireUser } from '@/features/auth/RequireUser';
import {
  claimMountedPageTitle,
  type PageFocusState,
  pageFocusStore,
} from '@/features/navigation/pageFocus';
import { TESTIDS } from '@/testids';
import { debugLogStore } from '@/utils/debugLogStore';

// Signed out, and the login prompt is cancelled: RequireUser leaves for Home (exitRoomFlow).
vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({
    user: null,
    loading: false,
    error: null,
    isAuthenticated: false,
    needsWechatLogin: false,
    refreshUser: () => Promise.resolve(),
    retryInit: () => undefined,
  }),
}));
vi.mock('@/features/auth/loginRequests', () => ({
  requestLogin: () => Promise.resolve('cancelled'),
}));

/**
 * AppContent's commit hook, without its providers, and controls that stay mounted on every page (as
 * a persistent header's would): one pushes the rules step of the configuration page, one replaces
 * the current entry with the configuration page itself.
 */
function Frame() {
  const location = useLocation();
  const navigate = useNavigate();
  useLayoutEffect(claimMountedPageTitle, [location.key]);
  return (
    <>
      <Button onClick={() => void navigate('/config?step=Rules')}>常驻规则</Button>
      <Button onClick={() => void navigate('/config', { replace: true })}>常驻换回设置</Button>
      <Outlet />
    </>
  );
}

function Page({ title }: { readonly title: string }) {
  const navigate = useNavigate();
  return (
    <>
      <ScreenHeader title={title} />
      <Button onClick={() => void navigate('/settings')}>去设置</Button>
      <Button onClick={() => void navigate('/room')}>进房间</Button>
    </>
  );
}

/** A page whose code never finishes loading: its title never mounts. */
const NeverLoaded = lazy(() => new Promise<never>(() => undefined));

/**
 * The configuration page's shape: the board picker stacks over it by `?step=` and keeps it mounted.
 * Picking a board re-renders the opener away, hidden or removed.
 */
function ConfigPage() {
  const [params, setParams] = useSearchParams();
  const [picked, setPicked] = useState<'hidden' | 'removed' | null>(null);
  const step = params.get('step');
  return (
    <>
      <div hidden={step !== null}>
        <ScreenHeader title="狼人杀设置" />
        {picked !== 'removed' && (
          <span hidden={picked === 'hidden'}>
            <Button onClick={() => setParams({ step: 'BoardPicker' })}>选择板子</Button>
          </span>
        )}
        <Button onClick={() => setParams({ step: 'Rules' })}>规则</Button>
      </div>
      {step === 'BoardPicker' && (
        <>
          <ScreenHeader title="选择板子" />
          <Button onClick={() => setPicked('hidden')}>选好了，收起入口</Button>
          <Button onClick={() => setPicked('removed')}>选好了，移除入口</Button>
        </>
      )}
      {step === 'Rules' && <ScreenHeader title="规则" />}
    </>
  );
}

let unsubscribe: (() => void) | undefined;
let addLog: MockInstance<typeof debugLogStore.addLog>;

beforeEach(() => {
  addLog = vi.spyOn(debugLogStore, 'addLog');
});

afterEach(() => {
  unsubscribe?.();
  unsubscribe = undefined;
  addLog.mockRestore();
});

/** Every log line written since the test began, at `level` (the debug panel receives them all). */
const linesAt = (level: 'debug' | 'log' | 'warn' | 'error'): string[] =>
  addLog.mock.calls.flatMap(([line, at]) => (at === level ? [line] : []));

/** The page focus debug lines (`pageFocusLog.debug`). */
const focusDebugLines = (): string[] =>
  linesAt('debug').filter((line) => line.startsWith('[PageFocus] '));

/** The line `setPending` writes for each change of the focus request (`pageFocus.ts`). */
function pendingSet(change: string, page?: string): string {
  return `[PageFocus] focus pending set ${JSON.stringify(page === undefined ? { change } : { change, page })}`;
}

/** A normal flow logs nothing above debug. */
function expectNoWarnOrError(): void {
  expect([...linesAt('warn'), ...linesAt('error')]).toEqual([]);
}

function renderAt(path: string): DataRouter {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <Frame />,
        children: [
          { index: true, element: <Page title="首页" /> },
          { path: 'games', element: <Page title="创建游戏" /> },
          { path: 'settings', element: <Page title="设置" /> },
          { path: 'config', element: <ConfigPage />, handle: { page: { stackParam: 'step' } } },
          {
            path: 'signed-config',
            element: (
              <RequireUser loginSubtitle="登录后进入游戏配置">{() => <ConfigPage />}</RequireUser>
            ),
          },
          {
            path: 'loading',
            element: (
              <Suspense fallback={<p>加载中</p>}>
                <NeverLoaded />
              </Suspense>
            ),
          },
          {
            path: 'room',
            element: <p>房间</p>,
            handle: { page: { transition: 'none', title: false } },
          },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  unsubscribe = recordPageTransitions(router);
  render(<RouterProvider router={router} />);
  return router;
}

/** A tap as iOS delivers it: nothing focused, a click that gives no focus. */
function tapWithoutFocus(target: HTMLElement): void {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  expect(document.activeElement).toBe(document.body);
  act(() => {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  // The click itself focused nothing: whatever holds focus now was moved there by page focus.
  expect(document.activeElement).not.toBe(target);
}

const title = (name: string) => screen.findByRole('heading', { level: 1, name });

describe('page focus over a real data router', () => {
  it('the first page load moves no focus', async () => {
    renderAt('/');
    await title('首页');
    expect(document.activeElement).toBe(document.body);
  });

  it('a forward page change focuses the new page title, also from a tap that gave no focus', async () => {
    renderAt('/');
    tapWithoutFocus(await screen.findByRole('button', { name: '去设置' }));
    const settings = await title('设置');
    await waitFor(() => expect(document.activeElement).toBe(settings));
  });

  it('back to a page focuses its title', async () => {
    const router = renderAt('/');
    await act(() => router.navigate('/settings'));
    await act(() => router.navigate(-1));
    const home = await title('首页');
    await waitFor(() => expect(document.activeElement).toBe(home));
  });

  it('a search-only change on the same page leaves focus where it is', async () => {
    const router = renderAt('/games');
    const key = await screen.findByRole('button', { name: '去设置' });
    key.focus();
    await act(() => router.navigate('/games?purpose=guide'));
    expect(document.activeElement).toBe(key);
  });

  it('a page with no title (the room) leaves no focus request behind', async () => {
    const router = renderAt('/');
    await act(() => router.navigate('/room'));
    const key = document.createElement('button');
    document.body.append(key);
    key.focus();
    // A title that mounts later (none was requested) does not take focus.
    await act(() => router.navigate('/room?x=1'));
    expect(document.activeElement).toBe(key);
    key.remove();
  });

  it('a ?step= push focuses the step title; back focuses the key that opened it (tap without focus)', async () => {
    const router = renderAt('/config');
    const opener = await screen.findByRole('button', { name: '选择板子' });
    tapWithoutFocus(opener);
    const picker = await title('选择板子');
    expect(router.state.location.search).toBe('?step=BoardPicker');
    await waitFor(() => expect(document.activeElement).toBe(picker));
    // The page below stays mounted, hidden.
    expect(opener.isConnected).toBe(true);
    expect(opener.checkVisibility()).toBe(false);
    await act(() => router.navigate(-1));
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('tells its readers of each change of the focus request, one version each', async () => {
    const seen: PageFocusState[] = [];
    const stop = pageFocusStore.subscribe(() => seen.push(pageFocusStore.getSnapshot()));
    try {
      const router = renderAt('/config');
      const opener = await screen.findByRole('button', { name: '选择板子' });
      seen.length = 0;
      const before = pageFocusStore.getSnapshot().version;
      tapWithoutFocus(opener);
      await title('选择板子');
      await waitFor(() => expect(pageFocusStore.getSnapshot().settled).toBe(true));
      await act(() => router.navigate(-1));
      await waitFor(() => expect(document.activeElement).toBe(opener));
      // Page change, title claimed, page change back, the opener claimed in the title's place.
      expect(seen).toEqual([
        { version: before + 1, settled: false },
        { version: before + 2, settled: true },
        { version: before + 3, settled: false },
        { version: before + 4, settled: true },
      ]);
      expect(focusDebugLines()).toContain(pendingSet('step trigger claimed'));
    } finally {
      stop();
    }
  });

  it('an arrival raised during a ?step= return surfaces once the opener takes focus', async () => {
    render(<AppToaster />);
    try {
      const router = renderAt('/config');
      const opener = await screen.findByRole('button', { name: '选择板子' });
      tapWithoutFocus(opener);
      await title('选择板子');
      await act(async () => {
        const back = router.navigate(-1);
        // Raised while the return's focus request waits for the page below.
        toast.arrival('info', '对局奖励到账');
        await back;
      });
      await waitFor(() => expect(document.activeElement).toBe(opener));
      expect(await screen.findByTestId(TESTIDS.toast)).toHaveTextContent('对局奖励到账');
      const held = linesAt('debug').findIndex((line) => line.startsWith('[Toast] arrival held'));
      const claimed = linesAt('debug').indexOf(pendingSet('step trigger claimed'));
      const surfaced = linesAt('debug').findIndex((line) =>
        line.startsWith('[Toast] arrival surfaced'),
      );
      expect(linesAt('debug')[held]).toContain('"focusPage":"0-3"');
      expect(held).toBeLessThan(claimed);
      expect(claimed).toBeLessThan(surfaced);
    } finally {
      discardQueuedArrivals('test cleanup');
    }
  });

  it('back from ?step=Rules returns to the key that opened the rules', async () => {
    const router = renderAt('/config');
    const opener = await screen.findByRole('button', { name: '规则' });
    tapWithoutFocus(opener);
    await title('规则');
    await act(() => router.navigate(-1));
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('a step pushed by code (no tap) returns focus to the page title', async () => {
    const router = renderAt('/config');
    const configTitle = await title('狼人杀设置');
    await act(() => router.navigate('/config?step=BoardPicker'));
    await title('选择板子');
    await act(() => router.navigate(-1));
    await waitFor(() => expect(document.activeElement).toBe(configTitle));
  });

  it('an opener is used once: a second push by code from the same entry returns to the title', async () => {
    const router = renderAt('/config');
    const opener = await screen.findByRole('button', { name: '选择板子' });
    tapWithoutFocus(opener);
    await title('选择板子');
    await act(() => router.navigate(-1));
    await waitFor(() => expect(document.activeElement).toBe(opener));
    await act(() => router.navigate('/config?step=BoardPicker'));
    await title('选择板子');
    await act(() => router.navigate(-1));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { level: 1, name: '狼人杀设置' }),
      ),
    );
  });

  it('leaving the stacked route forgets its openers', async () => {
    const router = renderAt('/config');
    const opener = await screen.findByRole('button', { name: '选择板子' });
    tapWithoutFocus(opener);
    await title('选择板子');
    await act(() => router.navigate('/settings'));
    await act(() => router.navigate(-1));
    // Back on the step page (the picker): its own title, not a remembered opener.
    const picker = await title('选择板子');
    await waitFor(() => expect(document.activeElement).toBe(picker));
    await act(() => router.navigate(-1));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { level: 1, name: '狼人杀设置' }),
      ),
    );
  });

  it('leaving the stacked route forgets an opener that stays mounted', async () => {
    // The opener outlives the route change (still connected and visible), so only the forget on
    // leaving the route keeps a later return from handing it focus.
    const router = renderAt('/config');
    const opener = await screen.findByRole('button', { name: '常驻规则' });
    tapWithoutFocus(opener);
    await title('规则');
    await act(() => router.navigate('/settings'));
    await title('设置');
    await act(() => router.navigate(-1));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: '规则' })),
    );
    await act(() => router.navigate(-1));
    expect(opener.isConnected && opener.checkVisibility()).toBe(true);
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { level: 1, name: '狼人杀设置' }),
      ),
    );
  });

  it('a tap spent on a page change is not taken by a later push from code', async () => {
    // The tap replaces the entry (no push records it); the push that follows comes from code, so
    // back from it lands on the page title, not on the key tapped one page change earlier. The
    // configuration title stays mounted throughout, so only the trigger record decides the focus.
    const router = renderAt('/config?step=Rules');
    await title('规则');
    const replacer = screen.getByRole('button', { name: '常驻换回设置' });
    tapWithoutFocus(replacer);
    const configTitle = await title('狼人杀设置');
    await waitFor(() => expect(document.activeElement).toBe(configTitle));
    await act(() => router.navigate('/config?step=BoardPicker'));
    await title('选择板子');
    await act(() => router.navigate(-1));
    expect(replacer.isConnected && replacer.checkVisibility()).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(configTitle));
  });

  it.each([
    ['hidden', '选好了，收起入口'],
    ['removed', '选好了，移除入口'],
  ])(
    'back to a step whose opener was %s focuses the title instead, noted for the debug panel',
    async (_how, pick) => {
      const router = renderAt('/config');
      const opener = await screen.findByRole('button', { name: '选择板子' });
      tapWithoutFocus(opener);
      await title('选择板子');
      act(() => {
        screen.getByRole('button', { name: pick }).click();
      });
      await act(() => router.navigate(-1));
      const configTitle = await title('狼人杀设置');
      await waitFor(() => expect(document.activeElement).toBe(configTitle));
      expect(focusDebugLines()).toEqual([
        pendingSet('page change', '0-3?step=BoardPicker'),
        pendingSet('title claimed'),
        pendingSet('page change', '0-3'),
        expect.stringMatching(/^\[PageFocus\] step trigger gone, focusing the title /),
        pendingSet('title claimed'),
      ]);
      expectNoWarnOrError();
    },
  );
});

// The pages whose title never shows are normal flows (plan §6): nothing above debug is logged and
// focus goes only where page focus puts it.
describe('page focus in the normal flows that show no title', () => {
  it('a direct link to the configuration while signed out: cancelling the login lands on Home', async () => {
    renderAt('/signed-config');
    const home = await title('首页');
    await waitFor(() => expect(document.activeElement).toBe(home));
    expect(screen.queryByRole('heading', { level: 1, name: '狼人杀设置' })).toBeNull();
    expect(focusDebugLines()).toEqual([
      pendingSet('page change', '0-0'),
      pendingSet('title claimed'),
    ]);
    expectNoWarnOrError();
  });

  it('the configuration opened while signed out: the login prompt stands in for its title', async () => {
    const router = renderAt('/');
    await title('首页');
    await act(() => router.navigate('/signed-config'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    const home = await title('首页');
    await waitFor(() => expect(document.activeElement).toBe(home));
    expect(focusDebugLines()).toEqual([
      pendingSet('page change', '0-4'),
      expect.stringMatching(/^\[PageFocus\] page left before its title showed /),
      pendingSet('page change', '0-0'),
      pendingSet('title claimed'),
    ]);
    expectNoWarnOrError();
  });

  it('back while a page is still loading: the page below takes focus', async () => {
    const router = renderAt('/');
    await title('首页');
    await act(() => router.navigate('/loading'));
    await screen.findByText('加载中');
    await act(() => router.navigate(-1));
    const home = await title('首页');
    await waitFor(() => expect(document.activeElement).toBe(home));
    expect(focusDebugLines()).toEqual([
      pendingSet('page change', '0-5'),
      expect.stringMatching(/^\[PageFocus\] page left before its title showed /),
      pendingSet('page change', '0-0'),
      pendingSet('title claimed'),
    ]);
    expectNoWarnOrError();
  });

  it('entering the room moves no focus', async () => {
    renderAt('/');
    tapWithoutFocus(await screen.findByRole('button', { name: '进房间' }));
    await screen.findByText('房间');
    expect(document.activeElement).toBe(document.body);
    // The room has no title: the page change leaves no request to claim.
    expect(focusDebugLines()).toEqual([pendingSet('page change')]);
    expectNoWarnOrError();
  });
});

// The opener listener lives exactly as long as the router subscription that reads it: nothing is
// registered by importing the module, and the subscription's cleanup removes it.
describe('step opener tracking', () => {
  type PageFocusModule = typeof import('@/features/navigation/pageFocus');
  const fresh = async (): Promise<PageFocusModule> => {
    vi.resetModules();
    return import('@/features/navigation/pageFocus');
  };

  it('importing page focus registers no listener', async () => {
    const add = vi.spyOn(document, 'addEventListener');
    await fresh();
    expect(add.mock.calls.filter(([type]) => type === 'click')).toEqual([]);
    add.mockRestore();
  });

  it('a second listener while one is live is a wiring bug', async () => {
    const focus = await fresh();
    const stop = focus.trackStepOpeners(document);
    expect(() => focus.trackStepOpeners(document)).toThrow('trackStepOpeners is already listening');
    stop();
    focus.trackStepOpeners(document)();
  });

  it('after the cleanup a click is no longer taken as an opener', async () => {
    const focus = await fresh();
    const opener = document.createElement('button');
    const pageTitle = document.createElement('h1');
    pageTitle.tabIndex = -1;
    document.body.append(opener, pageTitle);
    const forgetTitle = focus.pageTitleRef(pageTitle);
    const back = (entry: string) => {
      focus.requestPageFocus('/config', true, entry);
      focus.claimMountedPageTitle();
    };

    const stop = focus.trackStepOpeners(document);
    opener.click();
    focus.rememberStepTrigger('while-tracking');
    back('while-tracking');
    expect(document.activeElement).toBe(opener);

    stop();
    opener.click();
    focus.rememberStepTrigger('after-cleanup');
    back('after-cleanup');
    expect(document.activeElement).toBe(pageTitle);

    forgetTitle();
    opener.remove();
    pageTitle.remove();
  });
});
