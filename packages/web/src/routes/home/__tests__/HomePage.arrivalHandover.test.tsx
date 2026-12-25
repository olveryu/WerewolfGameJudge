/**
 * An arrival notice (a reward credited in the background) raised around Home's sign-in handover,
 * over the real pieces that hand over: `HomePage`'s `requireAuth`, the login request store, the
 * login dialog, the join dialog, the data router with the app's page-change subscription
 * (`recordPageTransitions`) and the frame's commit hook, the real `ScreenHeader` title and the
 * real toast host. Only the sign-in request itself is a deferred the test resolves (the moment the
 * network answers), and Home's unrelated data is stubbed. The `/games` page is a stand-in: the
 * real picker draws the Pixi avatar scene, which needs WebGL (jsdom has none).
 *
 * The handover runs outside `act` on the real scheduler: inside `act` React queues its work in
 * `actQueue`, whose order can differ from a browser's. Cases (b) and (d1) are a React upgrade
 * guard for the host's release order (`AppToaster.tsx`, `useArrivalRelease`): they must stay
 * green on a react / react-dom upgrade, and a red one sends the design back, not the assertion.
 *
 * On main (before `toast.arrival`) the same triggers and recorder gave this timeline, with the
 * notice raised by `toast.success`: (b) the notice surfaced over the join dialog that opened in
 * the handover; (d1) it surfaced before the `/games` title took focus.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useLayoutEffect, useSyncExternalStore } from 'react';
import {
  createMemoryRouter,
  type DataRouter,
  Outlet,
  RouterProvider,
  useLocation,
} from 'react-router';
import { toast as sonnerToast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { pageFrame, recordPageTransitions } from '@/app/pageTransition';
import { AppToaster, discardQueuedArrivals, toast } from '@/components/AppToaster';
import { ScreenHeader } from '@/components/ScreenHeader';
import { LoginDialogSlot } from '@/features/auth/LoginDialogSlot';
import { loginRequestStore } from '@/features/auth/loginRequests';
import { claimMountedPageTitle } from '@/features/navigation/pageFocus';
import type { ClientGameModeOption } from '@/games/catalog';
import { observeLogLines } from '@/test-utils/logLines';
import { TESTIDS } from '@/testids';

import { HomePage } from '../HomePage';

const mocks = vi.hoisted(() => ({
  signIn: { resolve: null as (() => void) | null },
}));

// The stand-in picker has no shelves. Entry warming is covered by pageEntryImages.contract.test.tsx.
vi.mock('@/features/navigation/useWarmGamePicker', () => ({ useWarmGamePicker: () => {} }));
// The appearance page's entry images are warmed through the query cache, which these tests leave out.
vi.mock('@/features/product/appearanceEntryImages', () => ({ useWarmAppearancePage: () => {} }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({ user: null, loading: false, error: null }),
}));
vi.mock('@/features/auth/authMutations', () => {
  const mutation = () => ({ mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false });
  return {
    useSignOut: mutation,
    useSignInAnonymously: mutation,
    // The sign-in request answers when the test resolves it.
    useSignInWithEmail: () => ({
      mutateAsync: () =>
        new Promise<void>((resolve) => {
          mocks.signIn.resolve = resolve;
        }),
      isPending: false,
    }),
    useSignUpWithEmail: mutation,
    useForgotPassword: mutation,
    useResetPassword: mutation,
  };
});
vi.mock('@/features/feedback/queries/useUnreadFeedback', () => ({
  useUnreadFeedback: () => ({ data: undefined, isError: false, setUnreadFeedbackCount: vi.fn() }),
}));
vi.mock('@/features/gacha/queries/useGachaQuery', () => ({
  useGachaStatusQuery: () => ({ data: undefined }),
}));
vi.mock('@/features/home/services/announcementReceiptStore', () => ({
  hasSeenAnnouncement: () => true,
  markAnnouncementSeen: vi.fn(),
}));
vi.mock('@/games/catalog', () => ({
  GAME_ROLE_PORTRAITS: [{ image: { gameType: 'werewolf', roleId: 'seer', url: '/seer.webp' } }],
  GAME_MODE_OPTIONS: [] as ClientGameModeOption[],
  GAME_CREATE_OPTIONS: [] as ClientGameModeOption[],
  GAME_HOME_CREATE_OPTIONS: [] as ClientGameModeOption[],
  GAME_ANNOUNCEMENT_TABS: [],
}));
vi.mock('@/config/version', () => ({ APP_VERSION: 'v2.9.0' }));
// Home reads the room directory only to check a recent room; these users have none.
vi.mock('@/contexts/ServiceContext', () => ({ useServices: () => ({ roomDirectory: {} }) }));

const REWARD_TITLE = '每日登录奖励';

/** Which trigger point may raise the notice in this test; each fires once, then disarms itself. */
let armed: 'loginClosed' | 'gamesIdle' | null = null;
let raised = 0;

/** The daily reward's notice, as `useAutoClaimDailyReward` raises it. */
function raise(): void {
  raised += 1;
  toast.arrival('success', REWARD_TITLE, { description: '获得 1 个普通卡包' });
}

/**
 * Raises the notice in the commit that closes the login dialog: its layout effect runs in that
 * commit, before `requireAuth`'s continuation (queued behind React's sync-lane microtask) runs.
 */
function LoginClosedProbe() {
  const pending = useSyncExternalStore(loginRequestStore.subscribe, loginRequestStore.getSnapshot);
  const open = pending !== null;
  useLayoutEffect(() => {
    if (open) return;
    if (armed !== 'loginClosed') return;
    armed = null;
    raise();
  }, [open]);
  return null;
}

/** AppContent's frame: the commit hook, the page frame, the login slot and the toast host. */
function Frame() {
  const location = useLocation();
  useLayoutEffect(claimMountedPageTitle, [location.key]);
  return (
    <>
      <div ref={pageFrame}>
        <Outlet />
      </div>
      <LoginDialogSlot />
      <LoginClosedProbe />
      <AppToaster />
    </>
  );
}

function GamesStandIn() {
  return <ScreenHeader title="创建房间" />;
}

/** One ordered record of what the user could see: dialogs opening and closing, toasts, focus. */
let timeline: string[] = [];
let observer: MutationObserver | undefined;
let openDialogs: string[] = [];
let toastInserts: { activeIsTitle: boolean; openDialogs: string[] }[] = [];
const onFocusIn = (event: FocusEvent) => {
  if (event.target instanceof HTMLElement && event.target.tagName === 'H1') {
    timeline.push(`focus h1「${event.target.textContent}」`);
  }
};

function openDialogNames(): string[] {
  return [...document.querySelectorAll<HTMLElement>('[role=dialog][data-state=open]')].map(
    (node) => node.dataset.testid ?? node.id,
  );
}

function containsToast(node: Node): boolean {
  return (
    node instanceof Element &&
    (node.matches(`[data-testid=${TESTIDS.toast}]`) ||
      node.querySelector(`[data-testid=${TESTIDS.toast}]`) !== null)
  );
}

/**
 * Records the state at the end of the task that made each change: sonner inserts a toast in its
 * own setTimeout (flushSync), so nothing else changes focus or dialogs in that task.
 */
function startRecording(): void {
  observer = new MutationObserver((records) => {
    const now = openDialogNames();
    for (const name of openDialogs) if (!now.includes(name)) timeline.push(`closed ${name}`);
    for (const name of now) if (!openDialogs.includes(name)) timeline.push(`opened ${name}`);
    openDialogs = now;
    if (records.some((record) => [...record.addedNodes].some(containsToast))) {
      const active = document.activeElement;
      const activeIsTitle = active?.tagName === 'H1' && active.textContent === '创建房间';
      toastInserts.push({ activeIsTitle, openDialogs: now });
      timeline.push(`toast (active: ${active?.tagName ?? 'none'}, open: [${now.join(',')}])`);
    }
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-state'],
  });
  document.addEventListener('focusin', onFocusIn);
}

const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
let previousActEnvironment: boolean | undefined;
let stopTransitions: (() => void) | undefined;
let stopGamesTrigger: (() => void) | undefined;
let logs: ReturnType<typeof observeLogLines>;

const LOGGED_PREFIXES = [
  '[PageTransition] forward',
  '[PageFocus] focus pending set',
  '[ModalPresence] modal',
  '[Toast] arrival',
];

beforeEach(({ onTestFailed, task }) => {
  // The recorded handover is what a failing order assertion needs to be read.
  onTestFailed(() => {
    process.stdout.write(`TIMELINE ${task.name}: ${timeline.join(' → ')}\n`);
  });
  armed = null;
  raised = 0;
  mocks.signIn.resolve = null;
  timeline = [];
  openDialogs = [];
  toastInserts = [];
  previousActEnvironment = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
  logs = observeLogLines((line) => {
    if (LOGGED_PREFIXES.some((prefix) => line.startsWith(prefix))) timeline.push(line);
  });
});

afterEach(() => {
  // Outside act, like the handover: the cleanup's own updates run on the real scheduler.
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
  loginRequestStore.getSnapshot()?.settle('cancelled');
  discardQueuedArrivals('test cleanup');
  // sonner keeps its toasts in module state and replays the active ones to the next host.
  sonnerToast.dismiss();
  armed = null;
  observer?.disconnect();
  observer = undefined;
  document.removeEventListener('focusin', onFocusIn);
  stopGamesTrigger?.();
  stopGamesTrigger = undefined;
  stopTransitions?.();
  stopTransitions = undefined;
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  logs.restore();
});

function renderHome(): DataRouter {
  const router = createMemoryRouter([
    {
      path: '/',
      element: <Frame />,
      children: [
        { index: true, element: <HomePage /> },
        { id: 'games', path: 'games', element: <GamesStandIn /> },
      ],
    },
  ]);
  stopTransitions = recordPageTransitions(router);
  // Registered after recordPageTransitions (subscribers run in order), so the focus request for
  // `/games` is already written and React Router's own subscription has not rendered the page yet.
  stopGamesTrigger = router.subscribe((state) => {
    if (armed !== 'gamesIdle') return;
    if (state.navigation.state !== 'idle' || state.location.pathname !== '/games') return;
    armed = null;
    raise();
  });
  render(<RouterProvider router={router} />);
  startRecording();
  return router;
}

/** Presses a home key behind sign-in and fills the email sign-in form, up to its submit. */
async function signInFrom(homeKey: string): Promise<void> {
  fireEvent.click(screen.getByTestId(homeKey));
  await submitEmailSignIn();
}

/** Fills the open login dialog's email form and submits it. */
async function submitEmailSignIn(): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: '邮箱登录' }));
  fireEvent.change(screen.getByPlaceholderText('邮箱'), { target: { value: 'a@b.c' } });
  fireEvent.change(screen.getByPlaceholderText('密码'), { target: { value: 'secret1' } });
  fireEvent.click(screen.getByRole('button', { name: '登录' }));
  await waitFor(() => expect(mocks.signIn.resolve).not.toBe(null));
}

/** The sign-in answers: from here the handover runs on the real scheduler, outside act. */
function answerSignIn(): void {
  const resolve = mocks.signIn.resolve;
  if (resolve === null) throw new Error('the sign-in request was not sent');
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
  resolve();
}

async function expectOneToast(): Promise<void> {
  await waitFor(() => expect(toastInserts).toHaveLength(1));
  expect(raised).toBe(1);
  expect(screen.getAllByTestId(TESTIDS.toast)).toHaveLength(1);
  expect(lines('[Toast] arrival queued')).toHaveLength(1);
  expect(lines('[Toast] arrival surfaced')).toHaveLength(1);
}

/** The recorded log lines starting with `prefix`. */
function lines(prefix: string): string[] {
  return timeline.filter((line) => line.startsWith(prefix));
}

/** Where the first entry starting with `prefix` (and containing `part`) sits in the timeline. */
function at(prefix: string, part = ''): number {
  const index = timeline.findIndex((line) => line.startsWith(prefix) && line.includes(part));
  if (index === -1) throw new Error(`no "${prefix}" containing "${part}" in the timeline`);
  return index;
}

/** The join dialog's cancel key, pressed outside act like the rest of the handover. */
async function closeJoinDialog(): Promise<void> {
  await waitFor(() => expect(openDialogNames()).toEqual([TESTIDS.joinRoomDialog]));
  expect(toastInserts).toHaveLength(0);
  screen.getByTestId(TESTIDS.joinRoomCancelButton).click();
}

/** A notice that waited for the join dialog: held by it, surfaced after it closed, never over it. */
function expectHeldByJoinDialog(): void {
  expect(toastInserts[0]?.openDialogs).toEqual([]);
  const held = at('[Toast] arrival held', 'JoinRoomDialog');
  const closed = at('[ModalPresence] modal closed', '"name":"JoinRoomDialog"');
  expect(held).toBeLessThan(closed);
  expect(closed).toBeLessThan(at('[Toast] arrival surfaced'));
}

describe('arrival notice around the Home sign-in handover', () => {
  it('(a) raised while the login dialog is open: waits for the dialogs to close', async () => {
    renderHome();
    fireEvent.click(screen.getByTestId(TESTIDS.homeEnterRoomButton));
    await screen.findByTestId(TESTIDS.loginDialog);
    raise();
    await submitEmailSignIn();
    await waitFor(() => expect(mocks.signIn.resolve).not.toBe(null));
    answerSignIn();
    await closeJoinDialog();
    await expectOneToast();
    expect(at('[Toast] arrival held', 'LoginDialog')).toBeLessThan(
      at('[Toast] arrival held', 'JoinRoomDialog'),
    );
    expectHeldByJoinDialog();
  });

  it('(b) raised in the commit that closes the login dialog: waits for the join dialog', async () => {
    renderHome();
    await signInFrom(TESTIDS.homeEnterRoomButton);
    armed = 'loginClosed';
    answerSignIn();
    await closeJoinDialog();
    await expectOneToast();
    expect(armed).toBe(null);
    // The notice went into the handover's gap: queued after the login dialog closed, held once
    // the join dialog opened.
    const loginClosed = at('[ModalPresence] modal closed', '"name":"LoginDialog"');
    const queued = at('[Toast] arrival queued');
    const joinOpened = at('[ModalPresence] modal opened', '"name":"JoinRoomDialog"');
    const held = at('[Toast] arrival held');
    expect(loginClosed).toBeLessThan(queued);
    expect(queued).toBeLessThan(joinOpened);
    expect(joinOpened).toBeLessThan(held);
    expect(timeline[held]).toContain('JoinRoomDialog');
    expectHeldByJoinDialog();
  });

  it('(c) raised while the join dialog is open: waits for it to close', async () => {
    renderHome();
    await signInFrom(TESTIDS.homeEnterRoomButton);
    answerSignIn();
    await waitFor(() => expect(openDialogNames()).toEqual([TESTIDS.joinRoomDialog]));
    raise();
    await closeJoinDialog();
    await expectOneToast();
    expectHeldByJoinDialog();
  });

  it('(d1) raised on the page change to /games: waits for its title to take focus', async () => {
    renderHome();
    await signInFrom(TESTIDS.homeCreateRoomButton);
    armed = 'gamesIdle';
    answerSignIn();
    await expectOneToast();
    expect(armed).toBe(null);
    expect(toastInserts[0]?.activeIsTitle).toBe(true);
    const pageChange = at('[PageFocus] focus pending set', '"page":"games"');
    const queued = at('[Toast] arrival queued');
    const held = at('[Toast] arrival held');
    const claimed = at('[PageFocus] focus pending set', '"change":"title claimed"');
    expect(pageChange).toBeLessThan(queued);
    expect(queued).toBeLessThan(held);
    expect(held).toBeLessThan(claimed);
    expect(claimed).toBeLessThan(at('[Toast] arrival surfaced'));
    expect(timeline[held]).toContain('"focusPage":"games"');
    expect(timeline[held]).toContain('"modals":[]');
    expect(lines('[PageTransition] forward')).toHaveLength(1);
    expect(lines('[PageTransition] forward')[0]).toContain('"to":"games"');
  });

  it('(d2) raised after the /games title took focus: surfaces at once', async () => {
    renderHome();
    await signInFrom(TESTIDS.homeCreateRoomButton);
    answerSignIn();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: '创建房间' })),
    );
    raise();
    await expectOneToast();
    expect(toastInserts[0]?.activeIsTitle).toBe(true);
    expect(lines('[Toast] arrival held')).toHaveLength(0);
    expect(lines('[PageTransition] forward')).toHaveLength(1);
  });
});
