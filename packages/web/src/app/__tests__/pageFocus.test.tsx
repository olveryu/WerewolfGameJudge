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
import { useLayoutEffect } from 'react';
import {
  createMemoryRouter,
  type DataRouter,
  Outlet,
  RouterProvider,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { recordPageTransitions } from '@/app/pageTransition';
import { Button } from '@/components/Button';
import { ScreenHeader } from '@/components/ScreenHeader';
import { claimMountedPageTitle } from '@/features/navigation/pageFocus';

/**
 * AppContent's commit hook, without its providers, and one control that stays mounted on every page
 * (as a persistent header's would): it opens the rules step of the configuration page.
 */
function Frame() {
  const location = useLocation();
  const navigate = useNavigate();
  useLayoutEffect(claimMountedPageTitle, [location.key]);
  return (
    <>
      <Button onClick={() => void navigate('/config?step=Rules')}>常驻规则</Button>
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
    </>
  );
}

/** The configuration page's shape: the board picker stacks over it by `?step=` and keeps it mounted. */
function ConfigPage() {
  const [params, setParams] = useSearchParams();
  const step = params.get('step');
  return (
    <>
      <div hidden={step !== null}>
        <ScreenHeader title="狼人杀设置" />
        <Button onClick={() => setParams({ step: 'BoardPicker' })}>选择板子</Button>
        <Button onClick={() => setParams({ step: 'Rules' })}>规则</Button>
      </div>
      {step === 'BoardPicker' && <ScreenHeader title="选择板子" />}
      {step === 'Rules' && <ScreenHeader title="规则" />}
    </>
  );
}

let unsubscribe: (() => void) | undefined;

afterEach(() => {
  unsubscribe?.();
  unsubscribe = undefined;
});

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
});
