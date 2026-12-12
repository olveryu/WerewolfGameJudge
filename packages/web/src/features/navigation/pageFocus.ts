import { log } from '@/utils/logger';

const pageFocusLog = log.extend('PageFocus');

/** The page whose title should take focus; set on every page change to a page that has a title. */
let pending: string | undefined;
/** Back down a ?step= stack: the key that opened the step, to take focus before the title. */
let pendingTrigger: HTMLElement | undefined;
/** Every mounted page title (ScreenHeader's h1, HomePage's main, RouteErrorPage's h1). */
const mountedTitles = new Set<HTMLElement>();
/** History entry key → the control activated on that entry to push a ?step= page over it. */
const stepTriggers = new Map<string, HTMLElement>();
/**
 * The control the user last activated, taken from the click itself, not from
 * document.activeElement: iOS Safari and the WeChat web view do not focus a tapped button. A
 * keyboard Enter / Space fires the same click on the same control. Taken by the next ?step= push,
 * and dropped on every page change. A click that navigates nowhere stays here until then: a later
 * ?step= push started by code, not by a click, would take it as its opener (no such push exists).
 */
let lastActivated: HTMLElement | undefined;
/** Set while trackStepOpeners listens; a second listener would be a wiring bug. */
let tracking = false;

function noteActivation(event: Event): void {
  if (event.target instanceof Element) {
    lastActivated =
      event.target.closest<HTMLElement>('button, a[href], summary, [role="button"]') ?? undefined;
  }
}

/**
 * Listens for the controls that open ?step= pages, for as long as the router subscription that
 * reads them (recordPageTransitions) lives; returns the matching cleanup.
 */
export function trackStepOpeners(target: Document): () => void {
  if (tracking) throw new Error('trackStepOpeners is already listening');
  tracking = true;
  target.addEventListener('click', noteActivation, { capture: true });
  return () => {
    target.removeEventListener('click', noteActivation, { capture: true });
    tracking = false;
    lastActivated = undefined;
    stepTriggers.clear();
  };
}

/** On a ?step= push: the control just activated on the entry below opened the step. */
export function rememberStepTrigger(entryKey: string): void {
  if (lastActivated !== undefined) stepTriggers.set(entryKey, lastActivated);
  lastActivated = undefined;
}

/** Leaving the stacked route: its entries' openers go with it. */
export function forgetStepTriggers(): void {
  stepTriggers.clear();
}

/**
 * Called by the router subscription on every page change. A request still pending is settled
 * first: its page never showed a title (a login prompt in place of the page, a maintenance or
 * WeChat gate, a page left while loading), which is a normal flow, so it is only noted for the
 * debug panel. The new page leaves a request only if it declares a title.
 */
export function requestPageFocus(identity: string, hasTitle: boolean, poppedTo?: string): void {
  if (pending !== undefined) {
    pageFocusLog.debug('page left before its title showed', { from: pending, to: identity });
  }
  pending = hasTitle ? identity : undefined;
  lastActivated = undefined;
  pendingTrigger = poppedTo === undefined ? undefined : stepTriggers.get(poppedTo);
  // Used once: a later return to the same entry (re-entered by another push) records afresh.
  if (poppedTo !== undefined) stepTriggers.delete(poppedTo);
}

function claim(title: HTMLElement): boolean {
  if (pending === undefined || !title.checkVisibility()) return false;
  pending = undefined;
  title.focus({ preventScroll: true });
  return true;
}

/** Ref callback for a page title: registers it, and takes a pending request when it mounts visible. */
export function pageTitleRef(title: HTMLElement | null): () => void {
  // React 19 calls a ref callback that returns a cleanup with the element only, never with null.
  if (title === null)
    throw new Error('pageTitleRef called with null: React runs the cleanup instead');
  mountedTitles.add(title);
  claim(title);
  return () => {
    mountedTitles.delete(title);
  };
}

/**
 * After a navigation commits. Back down a ?step= stack the page below never unmounted, so the
 * key that opened the step takes focus; if that key is gone (the page re-rendered it away, e.g.
 * after picking a board), that is a normal flow, noted for the debug panel, and the
 * already-mounted title takes the request instead.
 */
export function claimMountedPageTitle(): void {
  const trigger = pendingTrigger;
  pendingTrigger = undefined;
  if (pending !== undefined && trigger !== undefined) {
    if (trigger.isConnected && trigger.checkVisibility()) {
      pending = undefined;
      trigger.focus({ preventScroll: true });
      return;
    }
    pageFocusLog.debug('step trigger gone, focusing the title', { page: pending });
  }
  for (const title of mountedTitles) if (claim(title)) return;
}
