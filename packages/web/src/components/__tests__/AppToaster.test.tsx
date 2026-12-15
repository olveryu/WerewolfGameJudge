/**
 * The toast adapter, its theme contrast and the host's arrival queue (`toast.arrival`).
 *
 * Cases ⑤ ⑥ ⑦ ⑩ drive the handover outside `act`, on the real scheduler (inside `act` React
 * queues its work in `actQueue`, whose order can differ from a browser's). With the Home handover
 * cases in `HomePage.arrivalHandover.test.tsx` they are the React upgrade guard for the host's
 * release order: they must stay green on a react / react-dom upgrade, and a red one sends the
 * design back, not the assertion.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { act, render, screen, waitFor } from '@testing-library/react';
import { Component, Profiler, type ReactNode, useState, useSyncExternalStore } from 'react';
import { toast as sonnerToast } from 'sonner';
import type { MockInstance } from 'vitest';

import {
  AppToaster,
  discardQueuedArrivals,
  REASON_TOAST_DURATION_MS,
  toast,
} from '@/components/AppToaster';
import { DecisionDialog } from '@/components/DecisionDialog';
import { registerOpenModal } from '@/components/modalPresence';
import { pageFocusStore, pageTitleRef, requestPageFocus } from '@/features/navigation/pageFocus';
import { TESTIDS } from '@/testids';
import { colors } from '@/theme/colors';
import { contrast } from '@/theme/colorUtils';
import { debugLogStore } from '@/utils/debugLogStore';

const sheet = readFileSync(join(import.meta.dirname, '..', 'AppToaster.css'), 'utf8');

/** The `--color-*` token a rule of the sheet sets for `property`. */
function colorOf(selector: string, property: 'color' | 'background'): string {
  const start = sheet.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`AppToaster.css has no rule ${selector}`);
  const body = sheet.slice(start, sheet.indexOf('}', start));
  const match = new RegExp(`\\n\\s*${property}: var\\(--color-([a-z-]+)\\);`).exec(body);
  if (match?.[1] === undefined) throw new Error(`${selector} sets no ${property} token`);
  const key = match[1].replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
  if (!(key in colors)) throw new Error(`Unknown colour token --color-${match[1]}`);
  return colors[key as keyof typeof colors];
}

const CARD = ".app-toaster .app-toast[data-styled='true']";

describe('AppToaster theme contrast', () => {
  const surface = colorOf(CARD, 'background');

  it('keeps the title and the message at AA text contrast on the card', () => {
    expect(contrast(colorOf(CARD, 'color'), surface)).toBeGreaterThanOrEqual(4.5);
    expect(
      contrast(colorOf(`${CARD} .app-toast-description`, 'color'), surface),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps every type icon and the close key at AA contrast on the card', () => {
    for (const selector of [
      `${CARD} .app-toast-icon`,
      ".app-toaster .app-toast[data-type='success'] .app-toast-icon",
      ".app-toaster .app-toast[data-type='warning'] .app-toast-icon",
      ".app-toaster .app-toast[data-type='error'] .app-toast-icon",
      `${CARD} .app-toast-close`,
    ]) {
      expect(contrast(colorOf(selector, 'color'), surface)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('toast adapter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('holds an error toast for REASON_TOAST_DURATION_MS unless the caller sets a duration', () => {
    const error = vi.spyOn(sonnerToast, 'error').mockReturnValue(1);
    toast.error('保存失败', { description: '请稍后重试' });
    toast.error('保存失败', { duration: 1_000 });
    expect(error).toHaveBeenNthCalledWith(1, '保存失败', {
      testId: TESTIDS.toast,
      duration: REASON_TOAST_DURATION_MS,
      description: '请稍后重试',
    });
    expect(error).toHaveBeenNthCalledWith(2, '保存失败', {
      testId: TESTIDS.toast,
      duration: 1_000,
    });
  });

  it('draws a notice in the neutral info tone for REASON_TOAST_DURATION_MS', () => {
    const info = vi.spyOn(sonnerToast, 'info').mockReturnValue(1);
    const error = vi.spyOn(sonnerToast, 'error').mockReturnValue(1);
    toast.notice('未解锁', { description: '提升等级后随机解锁' });
    expect(info).toHaveBeenCalledWith('未解锁', {
      testId: TESTIDS.toast,
      duration: REASON_TOAST_DURATION_MS,
      description: '提升等级后随机解锁',
    });
    expect(error).not.toHaveBeenCalled();
  });

  it('renders one live region as a direct child of the body, so an open modal leaves it audible', async () => {
    render(<AppToaster />);
    await act(async () => {
      toast.info('已复制');
      await Promise.resolve();
    });
    const regions = [...document.body.children].filter(
      (node) => node.getAttribute('aria-live') === 'polite',
    );
    expect(regions).toHaveLength(1);
    expect(regions[0]?.getAttribute('aria-label')).toMatch(/^通知/);
  });
});

describe('arrival queue', () => {
  const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  let previousActEnvironment: boolean | undefined;
  let addLog: MockInstance<typeof debugLogStore.addLog>;

  /** Registrations a test opened and has not closed (closed after it, so none leak). */
  const openModals = new Set<() => void>();

  /** `registerOpenModal`, tracked for the cleanup. */
  function openModal(name: string): () => void {
    const unregister = registerOpenModal(name);
    const close = () => {
      openModals.delete(close);
      unregister();
    };
    openModals.add(close);
    return close;
  }

  beforeEach(() => {
    previousActEnvironment = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
    sonnerToast.dismiss();
    addLog = vi.spyOn(debugLogStore, 'addLog');
  });

  afterEach(() => {
    // Outside act: the cleanup's own updates run on the real scheduler.
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
    for (const close of openModals) close();
    // A focus request a failed test left waiting is claimed, so the next test starts settled.
    if (!pageFocusStore.getSnapshot().settled) render(<StandInTitle />);
    discardQueuedArrivals('test cleanup');
    // sonner keeps its toasts in module state and replays the active ones to the next host.
    sonnerToast.dismiss();
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    addLog.mockRestore();
  });

  /** The queue's, the registry's and the focus request's log lines, in order. */
  const queueLines = (): string[] =>
    addLog.mock.calls.flatMap(([line]) =>
      [
        '[Toast] arrival',
        '[Toast] arrivals',
        '[ModalPresence] ',
        '[PageFocus] focus pending set',
      ].some((prefix) => line.startsWith(prefix))
        ? [line]
        : [],
    );

  /** Where the first line starting with `prefix` (and containing `part`) sits. */
  function at(prefix: string, part = ''): number {
    const index = queueLines().findIndex((line) => line.startsWith(prefix) && line.includes(part));
    if (index === -1) throw new Error(`no "${prefix}" containing "${part}" logged`);
    return index;
  }

  const toastTitles = (): string[] =>
    screen.queryAllByTestId(TESTIDS.toast).map((node) => node.textContent ?? '');

  /** Lets the scheduler run every queued render and Effect (real timers). */
  async function settle(): Promise<void> {
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
  }

  /** The same, outside act. */
  const settleOutsideAct = () => new Promise((resolve) => setTimeout(resolve, 60));

  /** A page title standing in for the new page's: it takes the pending focus request on mount. */
  function StandInTitle() {
    return (
      <h1 ref={pageTitleRef} tabIndex={-1}>
        替身
      </h1>
    );
  }

  /** A light decision dialog with one line of text. */
  function Decision({ open, name }: { readonly open: boolean; readonly name: string }) {
    return (
      <DecisionDialog
        logName={name}
        open={open}
        onClose={null}
        title={name}
        actions={{ kind: 'auto', reason: 'Closed by the test.' }}
      >
        一行文字
      </DecisionDialog>
    );
  }

  it('① holds an arrival while a modal is registered and surfaces it once unregistered', async () => {
    render(<AppToaster />);
    const close = openModal('probe');
    act(() => toast.arrival('success', '每日登录奖励'));
    await settle();
    expect(toastTitles()).toEqual([]);
    act(close);
    await waitFor(() => expect(toastTitles()).toEqual(['每日登录奖励']));
    expect(at('[Toast] arrival held', '"modals":["probe"]')).toBeLessThan(
      at('[Toast] arrival surfaced'),
    );
  });

  it('② holds an arrival while the page focus request waits and surfaces it once claimed', async () => {
    const view = render(<AppToaster />);
    act(() => requestPageFocus('probe', true));
    act(() => toast.arrival('info', '对局奖励到账'));
    await settle();
    expect(toastTitles()).toEqual([]);
    view.rerender(
      <>
        <AppToaster />
        <StandInTitle />
      </>,
    );
    await waitFor(() => expect(toastTitles()).toEqual(['对局奖励到账']));
    expect(at('[Toast] arrival held', '"focusPage":"probe"')).toBeLessThan(
      at('[PageFocus] focus pending set', '"change":"title claimed"'),
    );
    expect(at('[PageFocus] focus pending set', '"change":"title claimed"')).toBeLessThan(
      at('[Toast] arrival surfaced'),
    );
  });

  it('③ waits for both gates and surfaces several arrivals in the order raised', async () => {
    const view = render(<AppToaster />);
    const close = openModal('probe');
    act(() => requestPageFocus('probe', true));
    act(() => {
      toast.arrival('success', '升级 Lv.3！');
      toast.arrival('info', '对局奖励到账');
    });
    act(close);
    await settle();
    expect(toastTitles()).toEqual([]);
    view.rerender(
      <>
        <AppToaster />
        <StandInTitle />
      </>,
    );
    await waitFor(() => expect(toastTitles()).toHaveLength(2));
    expect(
      queueLines()
        .filter((line) => line.startsWith('[Toast] arrival surfaced'))
        .map((line) => (JSON.parse(line.slice(line.indexOf('{'))) as { title: string }).title),
    ).toEqual(['升级 Lv.3！', '对局奖励到账']);
  });

  it('④ surfaces every other toast at once, also over an open modal', async () => {
    render(<AppToaster />);
    const close = openModal('probe');
    act(() => {
      toast.success('已复制');
      toast.error('保存失败');
    });
    await waitFor(() => expect(toastTitles()).toHaveLength(2));
    act(close);
  });

  it('⑤ one update closing a dialog and opening the next keeps the arrival held', async () => {
    let show: (which: 'first' | 'second' | null) => void = () => {
      throw new Error('not rendered');
    };
    function Pair() {
      const [which, setWhich] = useState<'first' | 'second' | null>('first');
      show = setWhich;
      return (
        <>
          <Decision open={which === 'first'} name="first" />
          <Decision open={which === 'second'} name="second" />
        </>
      );
    }
    render(
      <>
        <Pair />
        <AppToaster />
      </>,
    );
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
    toast.arrival('success', '每日登录奖励');
    await settleOutsideAct();
    show('second');
    await settleOutsideAct();
    expect(toastTitles()).toEqual([]);
    show(null);
    await waitFor(() => expect(toastTitles()).toEqual(['每日登录奖励']));
    expect(queueLines()).not.toContainEqual(
      expect.stringMatching(/^\[Toast\] arrival release rechecked closed/),
    );
    expect(at('[ModalPresence] modal opened', '"name":"second"')).toBeLessThan(
      at('[Toast] arrival held', '"modals":["second"]'),
    );
    expect(at('[ModalPresence] modal closed', '"name":"second"')).toBeLessThan(
      at('[Toast] arrival surfaced'),
    );
  });

  /** A store like the login request's: the first dialog closes when it publishes. */
  function createOpenStore() {
    let open = true;
    const listeners = new Set<() => void>();
    return {
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      getSnapshot: () => open,
      close: () => {
        open = false;
        for (const listener of listeners) listener();
      },
    };
  }

  function renderHandover(store: ReturnType<typeof createOpenStore>) {
    let openNext: () => void = () => {
      throw new Error('not rendered');
    };
    let closeNext: () => void = openNext;
    function Handover() {
      const firstOpen = useSyncExternalStore(store.subscribe, store.getSnapshot);
      const [nextOpen, setNextOpen] = useState(false);
      openNext = () => setNextOpen(true);
      closeNext = () => setNextOpen(false);
      return (
        <>
          <Decision open={firstOpen} name="first" />
          <Decision open={nextOpen} name="next" />
        </>
      );
    }
    render(
      <>
        <Handover />
        <AppToaster />
      </>,
    );
    return { openNext: () => openNext(), closeNext: () => closeNext() };
  }

  it('⑥ a dialog closed by a store and the next opened after an await keep the arrival held', async () => {
    const store = createOpenStore();
    const handover = renderHandover(store);
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
    toast.arrival('success', '每日登录奖励');
    await settleOutsideAct();
    // Like a sign-in: the store publishes (a sync-lane render), the awaited continuation opens
    // the next dialog (a default-lane update).
    const answered = Promise.resolve();
    store.close();
    await answered;
    handover.openNext();
    await settleOutsideAct();
    expect(toastTitles()).toEqual([]);
    expect(at('[ModalPresence] modal opened', '"name":"next"')).toBeLessThan(
      at('[Toast] arrival held', '"modals":["next"]'),
    );
    handover.closeNext();
    await waitFor(() => expect(toastTitles()).toEqual(['每日登录奖励']));
    expect(at('[ModalPresence] modal closed', '"name":"next"')).toBeLessThan(
      at('[Toast] arrival surfaced'),
    );
  });

  it('⑦ an arrival raised after the next dialog was set but before it commits waits for it', async () => {
    const store = createOpenStore();
    const handover = renderHandover(store);
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
    store.close();
    await settleOutsideAct();
    handover.openNext();
    toast.arrival('success', '每日登录奖励');
    await settleOutsideAct();
    expect(toastTitles()).toEqual([]);
    expect(queueLines()).not.toContainEqual(expect.stringMatching(/^\[Toast\] arrival surfaced/));
    handover.closeNext();
    await waitFor(() => expect(toastTitles()).toEqual(['每日登录奖励']));
    expect(at('[ModalPresence] modal closed', '"name":"next"')).toBeLessThan(
      at('[Toast] arrival surfaced'),
    );
  });

  it('⑧ discarding drops the waiting arrivals and logs them', async () => {
    render(<AppToaster />);
    const close = openModal('probe');
    act(() => toast.arrival('success', '每日登录奖励'));
    act(() => discardQueuedArrivals('auth session changed'));
    act(close);
    await settle();
    expect(toastTitles()).toEqual([]);
    expect(queueLines()).toContain(
      '[Toast] arrivals discarded {"reason":"auth session changed","titles":["每日登录奖励"]}',
    );
    expect(queueLines()).not.toContainEqual(expect.stringMatching(/^\[Toast\] arrival surfaced/));
  });

  it('⑨ a second host fails fast', () => {
    class Boundary extends Component<{ readonly children: ReactNode }, { message: string | null }> {
      override state = { message: null };
      static getDerivedStateFromError(error: unknown) {
        return { message: error instanceof Error ? error.message : 'non-Error thrown' };
      }
      override render() {
        return this.state.message ?? this.props.children;
      }
    }
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<AppToaster />);
    const second = render(
      <Boundary>
        <AppToaster />
      </Boundary>,
    );
    expect(second.container).toHaveTextContent('[FAIL-FAST] A second AppToaster mounted');
  });

  /**
   * Closes a gate in the layout phase of the commit that releases the queue: `onRender` runs
   * there, before that commit's passive Effects. The urgent commit after the arrival finishes
   * before the microtask that arms the probe, so the first armed `onRender` is the deferred one.
   */
  function renderWithReleaseProbe(closeGate: () => void) {
    let armed = false;
    let fired = false;
    const onRender = () => {
      if (!armed || fired) return;
      fired = true;
      closeGate();
    };
    const view = render(
      <Profiler id="toaster" onRender={onRender}>
        <AppToaster />
      </Profiler>,
    );
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
    toast.arrival('success', '每日登录奖励');
    queueMicrotask(() => {
      armed = true;
    });
    return { view, onRender, fired: () => fired };
  }

  it('⑩ a focus request made after the release commit, before its Effect, holds until claimed', async () => {
    const probe = renderWithReleaseProbe(() => requestPageFocus('probe', true));
    await waitFor(() =>
      expect(queueLines()).toContainEqual(
        expect.stringMatching(/^\[Toast\] arrival release rechecked closed/),
      ),
    );
    expect(probe.fired()).toBe(true);
    expect(toastTitles()).toEqual([]);
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
    probe.view.rerender(
      <>
        <Profiler id="toaster" onRender={probe.onRender}>
          <AppToaster />
        </Profiler>
        <StandInTitle />
      </>,
    );
    await waitFor(() => expect(toastTitles()).toEqual(['每日登录奖励']));
    const rechecked = at('[Toast] arrival release rechecked closed');
    const claimed = at('[PageFocus] focus pending set', '"change":"title claimed"');
    expect(rechecked).toBeLessThan(claimed);
    expect(claimed).toBeLessThan(at('[Toast] arrival surfaced'));
  });

  it('⑩ a modal opened after the release commit, before its Effect, holds until it closes', async () => {
    let close: (() => void) | undefined;
    const probe = renderWithReleaseProbe(() => {
      close = openModal('probe');
    });
    await waitFor(() =>
      expect(queueLines()).toContainEqual(
        expect.stringMatching(/^\[Toast\] arrival release rechecked closed/),
      ),
    );
    expect(probe.fired()).toBe(true);
    expect(toastTitles()).toEqual([]);
    if (close === undefined) throw new Error('the probe opened no modal');
    close();
    await waitFor(() => expect(toastTitles()).toEqual(['每日登录奖励']));
    const rechecked = at('[Toast] arrival release rechecked closed');
    const closed = at('[ModalPresence] modal closed', '"name":"probe"');
    expect(rechecked).toBeLessThan(closed);
    expect(closed).toBeLessThan(at('[Toast] arrival surfaced'));
  });

  it('⑪ an arrival raised while the queue surfaces surfaces too', async () => {
    render(<AppToaster />);
    const close = openModal('probe');
    act(() => toast.arrival('success', '每日登录奖励'));
    await settle();
    // Like the settlement inbox and the daily reward landing in one task: the second arrival is
    // raised while the first surfaces (on its log line), before the host renders again.
    let raised = false;
    const unsubscribe = debugLogStore.subscribe(() => {
      const latest = debugLogStore.getSnapshot().logs.at(-1);
      if (raised || latest?.message.startsWith('[Toast] arrival surfaced') !== true) return;
      raised = true;
      toast.arrival('info', '对局奖励到账');
    });
    try {
      act(close);
      await waitFor(() => expect(toastTitles()).toHaveLength(2));
    } finally {
      unsubscribe();
    }
    expect(raised).toBe(true);
    expect(toastTitles().toSorted()).toEqual(['对局奖励到账', '每日登录奖励'].toSorted());
  });
});
