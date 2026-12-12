import { addTransitionType, createRef, startTransition, type ViewTransitionInstance } from 'react';
import {
  type DataRouteObject,
  type DataRouter,
  NavigationType,
  type RouterState,
  useMatches,
} from 'react-router';
import { z } from 'zod';

import {
  forgetStepTriggers,
  rememberStepTrigger,
  requestPageFocus,
  trackStepOpeners,
} from '@/features/navigation/pageFocus';
import { log } from '@/utils/logger';

const pageTransitionLog = log.extend('PageTransition');

/** What a route says about itself as a page (docs/DESIGN.md「动效」). */
const pageHandleSchema = z
  .strictObject({
    page: z.strictObject({
      transition: z.literal('none').optional(),
      title: z.literal(false).optional(),
      stackParam: z.string().optional(),
    }),
  })
  .optional();

type PageHandle = NonNullable<z.infer<typeof pageHandleSchema>>['page'] | undefined;

interface Page {
  readonly route: string;
  readonly identity: string;
  readonly animates: boolean;
  readonly hasTitle: boolean;
}

/** The page frame AppContent renders: the one element a page push snapshots. */
export const pageFrame = createRef<HTMLDivElement>();

/**
 * The last forward page change: the history entry it lands on and the viewport top of the leaving
 * page's frame (where the user saw it). Only a forward change writes it; only the pin of a commit
 * for that same entry takes it.
 */
let forward: { readonly key: string; readonly leavingTop: number } | undefined;

/** route.id → own page handle, filled once by recordPageTransitions at module load. */
let handles: ReadonlyMap<string, PageHandle> | undefined;

function handleOf(routeId: string): PageHandle {
  if (handles === undefined) throw new Error('page handles read before recordPageTransitions');
  if (!handles.has(routeId)) {
    throw new Error(`route ${routeId} is not in the route table read at startup`);
  }
  return handles.get(routeId);
}

/**
 * Each route's own page handle, parsed once at startup over the whole (nested) route tree: a
 * malformed handle is a route-table bug and throws here, before the first render.
 */
function readPageHandles(
  routes: readonly DataRouteObject[],
  table = new Map<string, PageHandle>(),
): Map<string, PageHandle> {
  for (const route of routes) {
    table.set(route.id, pageHandleSchema.parse(route.handle)?.page);
    if (route.children !== undefined) readPageHandles(route.children, table);
  }
  return table;
}

/**
 * Whether a page may push: no route on its match chain declares `transition: 'none'`. The one
 * rule, used by pageOf and usePageAnimates.
 */
function animatesAlong(routeIds: readonly string[]): boolean {
  return !routeIds.some((routeId) => handleOf(routeId)?.transition === 'none');
}

/** The page a router state shows: the leaf route plus its stacked-page search param. */
function pageOf(state: RouterState): Page {
  const leaf = state.matches.at(-1);
  // A data router always matches at least the root route (a 404 matches it with an error).
  if (leaf === undefined)
    throw new Error(`router state has no matches: ${state.location.pathname}`);
  const chain = state.matches.map((match) => handleOf(match.route.id));
  const stackParam = chain.at(-1)?.stackParam;
  const step =
    stackParam === undefined ? null : new URLSearchParams(state.location.search).get(stackParam);
  return {
    route: leaf.route.id,
    identity: `${leaf.route.id}${step === null ? '' : `?${stackParam}=${step}`}`,
    animates: animatesAlong(state.matches.map((match) => match.route.id)),
    hasTitle: !chain.some((handle) => handle?.title === false),
  };
}

/**
 * Tags each forward page change with the 'page-forward' transition type (AppContent's one
 * `<ViewTransition name="page">` animates only that type) and asks for focus on every page
 * change: the new page's title, or, back down a ?step= stack, the key that opened the step (it
 * listens for those keys' clicks while subscribed; the cleanup stops both). Registered at module
 * load, before React Router's own subscription (its layout effect), so this runs first; the
 * microtask runs after React Router's startTransition(setState) has scheduled the root, so the
 * type is not dropped.
 */
export function recordPageTransitions(router: DataRouter): () => void {
  handles = readPageHandles(router.routes);
  let current = pageOf(router.state);
  let currentKey = router.state.location.key;
  const stopTracking = trackStepOpeners(document);
  const unsubscribe = router.subscribe((state, { flushSync }) => {
    if (state.navigation.state !== 'idle') return;
    const previous = current;
    const previousKey = currentKey;
    current = pageOf(state);
    currentKey = state.location.key;
    if (previous.identity === current.identity) return;
    // A ?step= push keeps the page below mounted (hidden): remember the control that opened it.
    if (previous.route !== current.route) forgetStepTriggers();
    else if (state.historyAction === NavigationType.Push) rememberStepTrigger(previousKey);
    requestPageFocus(
      current.identity,
      current.hasTitle,
      state.historyAction === NavigationType.Pop ? currentKey : undefined,
    );
    if (
      state.historyAction !== NavigationType.Push ||
      flushSync ||
      !previous.animates ||
      !current.animates
    ) {
      return;
    }
    // No page frame: the WeChat login entry or an error page replaces AppContent's frame.
    if (pageFrame.current === null) return;
    forward = { key: currentKey, leavingTop: pageFrame.current.getBoundingClientRect().top };
    pageTransitionLog.debug('forward', {
      from: previous.identity,
      to: current.identity,
      key: forward.key,
      leavingTop: forward.leavingTop,
    });
    // Inside startTransition: production does exactly this when there is no transition;
    // development otherwise logs a console.error first.
    queueMicrotask(() => startTransition(() => addTransitionType('page-forward')));
  });
  return () => {
    unsubscribe();
    stopTracking();
  };
}

/**
 * Whether the shown page's frame sits inside the page `<ViewTransition>`. A route that never
 * animates (the room, `transition: 'none'`) renders its frame beside it: React makes every
 * transition commit inside a `<ViewTransition>` wait for the subtree's unloaded images (up to
 * 800ms) even when `update` is 'none', and a page that never pushes must not pay that.
 */
export function usePageAnimates(): boolean {
  return animatesAlong(useMatches().map((match) => match.id));
}

/** The page boundary animates only for the 'page-forward' type (React's update-by-type object). */
const PAGE_UPDATE = { 'page-forward': 'page-forward', default: 'none' } as const;

/**
 * AppContent's `update` for the page boundary: only a PUSH commit that shows the entry a forward
 * change landed on may animate, and then only for the 'page-forward' type. A type left on the
 * root by a forward commit that a back press superseded is claimed by some later transition (a
 * REPLACE into a room, a search change, an in-page startTransition); that commit shows another
 * entry, or arrives by POP, so it gets 'none' here and does not push.
 */
export function pageUpdateFor(
  locationKey: string,
  navigationType: NavigationType,
): typeof PAGE_UPDATE | 'none' {
  return navigationType === NavigationType.Push && forward?.key === locationKey
    ? PAGE_UPDATE
    : 'none';
}

/**
 * `<ViewTransition onUpdate>` for the page boundary, called only for a commit whose `update`
 * resolved to 'page-forward'. The group does not morph (pageTransition.css), so it sits at the new
 * frame's box; the old image is pinned where the user saw the leaving page (transform, not top:
 * it composes with the push keyframes' `translate`).
 * React calls this from transition.ready.then with no catch: a throw would be an unhandled
 * rejection that leaves the old page on screen. So a record for another entry (structurally not
 * expected) is logged as an error and the push runs unpinned.
 */
export function pinLeavingPage(
  instance: ViewTransitionInstance,
  locationKey: string,
): (() => void) | undefined {
  const record = forward;
  const frame = pageFrame.current;
  if (record?.key !== locationKey || frame === null) {
    pageTransitionLog.error("page-forward update without this entry's forward record", {
      locationKey,
      recordKey: record?.key,
      frameMounted: frame !== null,
    });
    return undefined;
  }
  forward = undefined;
  const shift = record.leavingTop - frame.getBoundingClientRect().top;
  pageTransitionLog.debug('pin leaving page', { shift });
  const pin = instance.old.animate(
    { transform: [`translateY(${shift}px)`, `translateY(${shift}px)`] },
    { duration: 0, fill: 'forwards' },
  );
  return () => pin.cancel();
}
