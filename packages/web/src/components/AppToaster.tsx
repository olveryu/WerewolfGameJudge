/**
 * The app's only entry to sonner (pinned by `PACKAGE_ADAPTERS` in `eslint.config.mjs`): the one
 * toast host, rendered once by each root (the app and the admin console), and the `toast` calls
 * pages make. A toast tells the user something they can carry on past; a failure the user must act
 * on before going on stays an alert with its action key (`showAlert`, `utils/alert.ts`).
 *
 * The host draws the theme's card (`AppToaster.css`) and drops in under the screen header, so the
 * header's back key and room code stay visible. It is a child of the document body: an open modal
 * dialog hides the body's other children from assistive technology with `aria-hidden` but skips a
 * live region (`@zag-js/aria-hidden` ignores `[aria-live]`), and sonner's region is
 * `aria-live="polite"`, so a toast raised over a dialog is still announced.
 *
 * An arrival notice (`toast.arrival`: something credited in the background, not the answer to what
 * the user just did) waits in the host's queue while a modal dialog is open (`modalPresence.ts`)
 * or the page's focus request is pending (`pageFocus.ts`), and surfaces after one deferred render
 * once neither holds. Every other call surfaces at once.
 */
import './AppToaster.css';

import { useDeferredValue, useEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { toast as sonnerToast, Toaster } from 'sonner';

import { InkIcon } from '@/components/InkIcon';
import { modalPresenceStore, openModalNames } from '@/components/modalPresence';
import { pageFocusStore, pendingPageForLog } from '@/features/navigation/pageFocus';
import { TESTIDS } from '@/testids';
import { log } from '@/utils/logger';

const toastLog = log.extend('Toast');

/**
 * An error or a notice stays 6 s, the long end of the 4–6 s the community gives auto-dismissed
 * messages, because it carries a reason to read; sonner pauses the timer while the toast is hovered
 * or focused. Other toasts keep sonner's 4 s unless the caller passes a duration.
 */
export const REASON_TOAST_DURATION_MS = 6_000;

export interface ToastOptions {
  /** A second line under the title, e.g. why an operation failed. */
  readonly description?: string;
  /** Milliseconds on screen; `Infinity` keeps it until `toast.dismiss(id)`. */
  readonly duration?: number;
  /** A stable id: a toast with the same id replaces the visible one. */
  readonly id?: string;
}

/** An arrival's tone: the `toast` call it surfaces through. */
type ArrivalTone = 'success' | 'info';
/** An arrival has no id: it is never replaced or dismissed while it waits. */
type ArrivalOptions = Omit<ToastOptions, 'id'>;

interface QueuedArrival {
  readonly tone: ArrivalTone;
  readonly title: string;
  readonly options: ArrivalOptions | undefined;
  /** `performance.now()` when it was raised, for the wait in the log. */
  readonly at: number;
}

/** Arrivals waiting for the host, oldest first. */
let queued: readonly QueuedArrival[] = [];
/** Counts every `toast.arrival`: a new arrival always changes the host's snapshot. */
let enqueueSeq = 0;
/** What held the queue last (logged when it surfaces). */
let lastHold: {
  readonly modals: readonly string[];
  readonly focusPage: string | undefined;
} | null = null;
const queueListeners = new Set<() => void>();

/** The queue as the host reads it: 0 when empty, else the latest arrival's sequence number. */
const arrivalStore = {
  subscribe: (listener: () => void): (() => void) => {
    queueListeners.add(listener);
    return () => queueListeners.delete(listener);
  },
  getSnapshot: (): number => (queued.length === 0 ? 0 : enqueueSeq),
};

function emitQueue(): void {
  for (const listener of queueListeners) listener();
}

/**
 * Toast calls: a title and optional description. `error` is something that failed; `notice` is an
 * action the app turned down by its rules with nothing broken (locked, unavailable, not yet), drawn
 * with the neutral info tone. Both stay `REASON_TOAST_DURATION_MS`. The tone is the call's name:
 * there is no colour option. `arrival` is a notice raised from background work (a push, a poll, a
 * request the user did not start on this screen): it waits for the host (see the module comment).
 */
export const toast = {
  success: (title: string, options?: ToastOptions): void => {
    sonnerToast.success(title, { testId: TESTIDS.toast, ...options });
  },
  info: (title: string, options?: ToastOptions): void => {
    sonnerToast.info(title, { testId: TESTIDS.toast, ...options });
  },
  warning: (title: string, options?: ToastOptions): void => {
    sonnerToast.warning(title, { testId: TESTIDS.toast, ...options });
  },
  notice: (title: string, options?: ToastOptions): void => {
    sonnerToast.info(title, {
      testId: TESTIDS.toast,
      duration: REASON_TOAST_DURATION_MS,
      ...options,
    });
  },
  error: (title: string, options?: ToastOptions): void => {
    sonnerToast.error(title, {
      testId: TESTIDS.toast,
      duration: REASON_TOAST_DURATION_MS,
      ...options,
    });
  },
  dismiss: (id: string): void => {
    sonnerToast.dismiss(id);
  },
  arrival: (tone: ArrivalTone, title: string, options?: ArrivalOptions): void => {
    enqueueSeq += 1;
    queued = [...queued, { tone, title, options, at: performance.now() }];
    toastLog.debug('arrival queued', { title, queued: queued.length });
    emitQueue();
  },
};

/**
 * Drops every waiting arrival: they belong to the account whose session just changed (called by
 * the auth layer, `AuthContext.tsx`).
 */
export function discardQueuedArrivals(reason: string): void {
  if (queued.length === 0) return;
  toastLog.debug('arrivals discarded', { reason, titles: queued.map((item) => item.title) });
  queued = [];
  lastHold = null;
  emitQueue();
}

const TOAST_CLASS_NAMES = {
  toast: 'app-toast',
  content: 'app-toast-content',
  title: 'app-toast-title',
  description: 'app-toast-description',
  icon: 'app-toast-icon',
  closeButton: 'app-toast-close',
};

/** Set while a host is mounted: the queue has one reader. */
let hostMounted = false;

/** Marks the host mounted, failing fast on a second one; returns the release on unmount. */
function claimHost(): () => void {
  if (hostMounted) throw new Error('[FAIL-FAST] A second AppToaster mounted');
  hostMounted = true;
  return () => {
    hostMounted = false;
  };
}

/** The gate's state as one commit of the host saw it, for the log. */
interface GateCommit {
  readonly seq: number;
  readonly modalVersion: number;
  readonly focusVersion: number;
}

/** Records what holds the waiting arrivals (the host's Effect after a closed-gate commit). */
function noteArrivalsHeld(commit: GateCommit): void {
  lastHold = { modals: openModalNames(), focusPage: pendingPageForLog() };
  toastLog.debug('arrival held', {
    modals: lastHold.modals,
    focusPage: lastHold.focusPage,
    seq: commit.seq,
    modalVersion: commit.modalVersion,
    focusVersion: commit.focusVersion,
  });
}

/**
 * Surfaces the waiting arrivals, oldest first, unless the gate closed again after the commit that
 * released them (checked against both stores now); that reopening releases them in turn.
 */
function surfaceQueuedArrivals(releaseKey: string): void {
  if (modalPresenceStore.getSnapshot().open || !pageFocusStore.getSnapshot().settled) {
    toastLog.debug('arrival release rechecked closed', {
      releaseKey,
      modals: openModalNames(),
      focusPage: pendingPageForLog(),
    });
    return;
  }
  const items = queued;
  const heldBy = lastHold;
  queued = [];
  lastHold = null;
  for (const item of items) {
    toastLog.debug('arrival surfaced', {
      title: item.title,
      releaseKey,
      waitedMs: Math.round(performance.now() - item.at),
      heldByModals: heldBy?.modals,
      heldByFocusPage: heldBy?.focusPage,
    });
    toast[item.tone](item.title, item.options);
  }
  emitQueue();
}

/**
 * Surfaces the waiting arrivals once no modal is open and the page's focus request is settled.
 *
 * The release key is the arrival sequence plus both stores' change counts while the gate is open,
 * null while it is closed; every reopening changes a count, so the key differs from the last one
 * committed. `useDeferredValue` commits the key only after the urgent work: the store changes
 * that open the gate are sync-lane renders, and an update queued in the same task (a dialog
 * handed over after an await, React Router's page transition) commits before the deferred lane in
 * react-dom 19 (the handover tests in `AppToaster.test.tsx` and `HomePage.arrivalHandover.test.tsx`
 * pin this order). The Effect after that commit checks both stores again: a page change or a modal
 * may have come in between the commit and its passive Effects, and the next reopening commits a
 * new key and runs it again.
 *
 * The queue itself is read and written only by the module functions above, which the React
 * Compiler leaves alone (it compiles components and hooks). Inside a hook it treats module
 * bindings as constants: with the dequeue written in this Effect (babel-plugin-react-compiler 1.0)
 * it folded `const items = queued` into the loop after `queued = []`, so nothing surfaced.
 */
function useArrivalRelease(): void {
  const modal = useSyncExternalStore(modalPresenceStore.subscribe, modalPresenceStore.getSnapshot);
  const focus = useSyncExternalStore(pageFocusStore.subscribe, pageFocusStore.getSnapshot);
  const seq = useSyncExternalStore(arrivalStore.subscribe, arrivalStore.getSnapshot);
  const gateOpen = seq !== 0 && !modal.open && focus.settled;
  const releaseKey = gateOpen ? `${seq}:${modal.version}:${focus.version}` : null;
  const settledKey = useDeferredValue(releaseKey);

  useEffect(() => {
    if (seq === 0 || gateOpen) return;
    noteArrivalsHeld({ seq, modalVersion: modal.version, focusVersion: focus.version });
  }, [seq, gateOpen, modal.version, focus.version]);

  useEffect(() => {
    if (settledKey !== null) surfaceQueuedArrivals(settledKey);
  }, [settledKey]);
}

/** The one toast host; both roots render it, never at the same time. */
export function AppToaster() {
  useEffect(claimHost, []);
  useArrivalRelease();
  return createPortal(
    <Toaster
      className="app-toaster"
      position="top-center"
      offset={{ top: 'var(--app-toast-offset-top)' }}
      mobileOffset={{
        top: 'var(--app-toast-offset-top)',
        left: 'var(--app-toast-offset-inline)',
        right: 'var(--app-toast-offset-inline)',
      }}
      containerAriaLabel="通知"
      icons={{
        success: <InkIcon name="check" />,
        error: <InkIcon name="alert" />,
        warning: <InkIcon name="alert" />,
        info: <InkIcon name="info" />,
        close: <InkIcon name="close" />,
      }}
      closeButton
      toastOptions={{ classNames: TOAST_CLASS_NAMES, closeButtonAriaLabel: '关闭通知' }}
    />,
    document.body,
  );
}
