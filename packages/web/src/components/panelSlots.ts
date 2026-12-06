import { createContext } from 'react';

import type { UnsavedChanges } from './PanelDialog';

/**
 * A PanelDialog's slots (docs/DESIGN.md「浮层」): DOM rows of the panel that content rendered in
 * its body fills through a portal (`PanelDialogTabBar` a tab row, `PanelSubpage` the subpage
 * slot). A store rather than state: a slot mounting re-renders only what is placed in it, never
 * the panel and its drawer root.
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
 * The tab row of the panel page whose body renders here: the PanelDialog's, or the PanelSubpage's
 * when a subpage's body renders here; `null` anywhere else. Every dialog and drawer surface
 * (`AppDialog.Content`, `AppDrawer.Content`) resets it to `null`, so an overlay opened inside a
 * panel's body never reaches the outer panel's row, and the placed tab bar resets it for its own
 * `TabList`.
 */
export const PanelTabRowContext = createContext<ElementSlot | null>(null);

/** A subpage pushed over a panel's own content: Back (and Escape) leaves it. */
export interface ActiveSubpage {
  /** The subpage's current title, for errors and logs. */
  readonly getTitle: () => string;
  /** Leaves the subpage, asking first when leaving loses its edits (`closeUnlessUnsaved`). */
  readonly back: () => void;
}

/** A subpage on a panel's stack, with the control that opened it (focused again when it leaves). */
export interface StackedSubpage {
  readonly subpage: ActiveSubpage;
  readonly returnFocusTo: HTMLElement | null;
}

/**
 * Where a panel's subpages are drawn and which are open: a stack whose top one is shown (a board's
 * strategy pushed from the board picker pushed from the room settings). A subpage is pushed only
 * from the page on top (the panel's own content, or the top subpage's body); pushing from anywhere
 * else (two subpages open side by side) is a bug and throws.
 */
export interface PanelSubpageHost {
  readonly slot: ElementSlot;
  /**
   * Pushes `entry`, opened from `parent` (the subpage whose body it renders in, `null` for the
   * panel's own content); returns its removal.
   */
  readonly push: (entry: StackedSubpage, parent: ActiveSubpage | null) => () => void;
  readonly subscribe: (onChange: () => void) => () => void;
  /** Bottom first; a new array on every change. */
  readonly getStack: () => readonly StackedSubpage[];
}

function createPanelSubpageHost(getPanelTitle: () => string): PanelSubpageHost {
  let stack: readonly StackedSubpage[] = [];
  const { subscribe, notify } = createListeners();
  const name = (subpage: ActiveSubpage | null) =>
    subpage === null ? 'the panel content' : `「${subpage.getTitle()}」`;
  return {
    slot: createElementSlot(),
    push: (entry, parent) => {
      const top = stack.at(-1)?.subpage ?? null;
      if (top !== parent) {
        throw new Error(
          `[FAIL-FAST] Panel「${getPanelTitle()}」pushes subpage ${name(entry.subpage)} from ${name(parent)} while ${name(top)} is on top: a subpage opens only from the page on top`,
        );
      }
      stack = [...stack, entry];
      notify();
      return () => {
        stack = stack.filter((stacked) => stacked !== entry);
        notify();
      };
    },
    subscribe,
    getStack: () => stack,
  };
}

/** The edits and saves declared in a panel, combined; `declaredBy` names the ones that hold. */
export interface DeclaredUnsavedChanges extends UnsavedChanges {
  readonly declaredBy: readonly string[];
}

/**
 * The unsaved edits and saves in flight declared inside a panel (`useDeclareUnsavedChanges`, a
 * PanelSubpage's `unsavedChanges`): content that owns a draft deep in the panel's body declares
 * it here, and the panel's close asks or holds for it as for the panel's own form.
 */
export interface UnsavedChangesRegistry {
  readonly declare: (owner: object, label: string, unsavedChanges: UnsavedChanges) => void;
  readonly withdraw: (owner: object) => void;
  readonly subscribe: (onChange: () => void) => () => void;
  /** The same object until a declaration changes what it holds. */
  readonly getCombined: () => DeclaredUnsavedChanges;
}

const NOTHING_DECLARED: DeclaredUnsavedChanges = {
  isDirty: false,
  isSubmitting: false,
  declaredBy: [],
};

function createUnsavedChangesRegistry(): UnsavedChangesRegistry {
  const declarations = new Map<
    object,
    { readonly label: string; readonly unsavedChanges: UnsavedChanges }
  >();
  let combined = NOTHING_DECLARED;
  const { subscribe, notify } = createListeners();
  const recombine = () => {
    const holding = [...declarations.values()].filter(
      ({ unsavedChanges }) => unsavedChanges.isDirty || unsavedChanges.isSubmitting,
    );
    combined =
      holding.length === 0
        ? NOTHING_DECLARED
        : {
            isDirty: holding.some(({ unsavedChanges }) => unsavedChanges.isDirty),
            isSubmitting: holding.some(({ unsavedChanges }) => unsavedChanges.isSubmitting),
            declaredBy: holding.map(({ label }) => label),
          };
    notify();
  };
  return {
    declare: (owner, label, unsavedChanges) => {
      declarations.set(owner, { label, unsavedChanges });
      recombine();
    },
    withdraw: (owner) => {
      declarations.delete(owner);
      recombine();
    },
    subscribe,
    getCombined: () => combined,
  };
}

/** One PanelDialog, as content rendered in its body (and in its subpages) reaches it. */
export interface PanelHost {
  /** The panel's current title, for errors and logs. */
  readonly getTitle: () => string;
  /** Records the panel's title after a render that changed it. */
  readonly retitle: (title: string) => void;
  readonly subpages: PanelSubpageHost;
  readonly unsavedChanges: UnsavedChangesRegistry;
}

export function createPanelHost(title: string): PanelHost {
  let current = title;
  const getTitle = () => current;
  return {
    getTitle,
    retitle: (next) => {
      current = next;
    },
    subpages: createPanelSubpageHost(getTitle),
    unsavedChanges: createUnsavedChangesRegistry(),
  };
}

/**
 * The PanelDialog whose body (or one of its subpages) renders here; `null` anywhere else. Reset
 * like `PanelTabRowContext` by every dialog and drawer surface: an overlay opened from a panel
 * starts outside it.
 */
export const PanelHostContext = createContext<PanelHost | null>(null);

/** The subpage whose body renders here; `null` in a panel's own content and outside panels. */
export const PanelSubpageParentContext = createContext<ActiveSubpage | null>(null);
