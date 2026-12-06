import { createContext } from 'react';

/**
 * A PanelDialog's slots (docs/DESIGN.md「浮层」): DOM rows of the panel that content rendered in
 * its body fills through a portal (`PanelDialogTabBar` the tab row, `PanelSubpage` the subpage).
 * A store rather than state: a slot mounting re-renders only what is placed in it, never the
 * panel and its drawer root.
 */
export interface ElementSlot {
  readonly attach: (element: HTMLDivElement | null) => void;
  readonly subscribe: (onChange: () => void) => () => void;
  readonly getElement: () => HTMLDivElement | null;
}

function createListeners() {
  const listeners = new Set<() => void>();
  return {
    subscribe: (onChange: () => void) => {
      listeners.add(onChange);
      return () => {
        listeners.delete(onChange);
      };
    },
    notify: () => {
      for (const listener of listeners) listener();
    },
  };
}

export function createElementSlot(): ElementSlot {
  let element: HTMLDivElement | null = null;
  const { subscribe, notify } = createListeners();
  return {
    attach: (next) => {
      if (next === element) return;
      element = next;
      notify();
    },
    subscribe,
    getElement: () => element,
  };
}

/**
 * The tab row of the PanelDialog whose body renders here; `null` anywhere else. Every dialog and
 * drawer surface (`AppDialog.Content`, `AppDrawer.Content`) resets it to `null`, so an overlay
 * opened inside a panel's body never reaches the outer panel's row, and the placed tab bar resets
 * it for its own `TabList`.
 */
export const PanelTabRowContext = createContext<ElementSlot | null>(null);

/** The subpage pushed over a panel's own content: Back (and Escape) returns to the content. */
export interface ActiveSubpage {
  readonly back: () => void;
  /** The control in the panel that opened the subpage, focused again when it closes. */
  readonly returnFocusTo: HTMLElement | null;
}

/**
 * Where a panel's subpage is drawn, and which one is open. A panel shows one subpage at a time:
 * opening a second while one is open is a bug and throws.
 */
export interface PanelSubpageHost {
  readonly slot: ElementSlot;
  /** Registers the subpage; returns its unregister. */
  readonly open: (subpage: ActiveSubpage) => () => void;
  readonly subscribe: (onChange: () => void) => () => void;
  readonly getActive: () => ActiveSubpage | null;
}

export function createPanelSubpageHost(): PanelSubpageHost {
  let active: ActiveSubpage | null = null;
  const { subscribe, notify } = createListeners();
  return {
    slot: createElementSlot(),
    open: (subpage) => {
      if (active !== null) {
        throw new Error('[FAIL-FAST] A panel shows one subpage at a time');
      }
      active = subpage;
      notify();
      return () => {
        if (active !== subpage) return;
        active = null;
        notify();
      };
    },
    subscribe,
    getActive: () => active,
  };
}

/** The subpage host of the PanelDialog whose body renders here; reset like `PanelTabRowContext`. */
export const PanelSubpageContext = createContext<PanelSubpageHost | null>(null);
