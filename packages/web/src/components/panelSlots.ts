import { createContext } from 'react';

import type { UnsavedChanges } from './PanelDialog';

/**
 * A PanelDialog's slots (docs/DESIGN.md「浮层」): DOM rows of the panel that content rendered in
 * its body fills through a portal (`PanelHeaderActions` the title actions,
 * `PanelDialogTabBar` and `PanelDialogSelectBar` the tab row,
 * `PanelSubpage` the subpage slot). A store rather than state: a slot mounting re-renders only what
 * is placed in it, never the panel and its drawer root.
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

function createElementSlot(): ElementSlot {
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
 * Fixed rows of the panel page whose body renders here: the PanelDialog's, or the PanelSubpage's
 * when a subpage's body renders here; `null` anywhere else. Every dialog and drawer surface
 * (`AppDialog.Content`, `AppDrawer.Content`) resets it to `null`, so an overlay opened inside a
 * panel's body never reaches the outer panel's row, and the placed tab bar resets it for its own
 * `TabList`.
 */
export const PanelPageSlotsContext = createContext<{
  readonly actions: ElementSlot;
  readonly tabs: ElementSlot;
} | null>(null);

/** Each page keeps its own controls while a pushed step covers it. */
export function createPanelPageSlots() {
  return { actions: createElementSlot(), tabs: createElementSlot() };
}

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
 * strategy pushed from the board picker pushed from the room settings). The stack is the panel's
 * structure, not the order subpages register in: each subpage names the page whose body it renders
 * in (`parent`, read from `PanelSubpageParentContext`; `null` for the panel's own content), and the
 * stack is the chain from the panel's content down. A page and a subpage in its body that mount in
 * one commit register child first (React runs a child's layout effects before its parent's); the
 * chain holds both once the parent has registered too. A page pushes one subpage at a time: a
 * second subpage pushed from the same page (two open side by side) is a bug and throws.
 */
export interface PanelSubpageHost {
  readonly slot: ElementSlot;
  /**
   * Pushes `subpage`, rendered in the body of `parent`; returns its removal. `opener` (the control
   * focused when it mounted) is kept to focus again on the way back only when it was on the page
   * showing then, `parent`; a subpage mounted together with its parent was opened by no control
   * on it.
   */
  readonly push: (
    subpage: ActiveSubpage,
    parent: ActiveSubpage | null,
    opener: HTMLElement | null,
  ) => () => void;
  readonly subscribe: (onChange: () => void) => () => void;
  /** Bottom first; a new array on every change of the chain. */
  readonly getStack: () => readonly StackedSubpage[];
}

interface RegisteredSubpage {
  readonly stacked: StackedSubpage;
  readonly parent: ActiveSubpage | null;
}

function chainFromPanelContent(registered: readonly RegisteredSubpage[]): StackedSubpage[] {
  const chain: StackedSubpage[] = [];
  let page: ActiveSubpage | null = null;
  for (;;) {
    const child = registered.find((entry) => entry.parent === page);
    if (child === undefined) return chain;
    chain.push(child.stacked);
    page = child.stacked.subpage;
  }
}

function createPanelSubpageHost(getPanelTitle: () => string): PanelSubpageHost {
  let registered: readonly RegisteredSubpage[] = [];
  let stack: readonly StackedSubpage[] = [];
  const { subscribe, notify } = createListeners();
  const name = (subpage: ActiveSubpage | null) =>
    subpage === null ? 'the panel content' : `「${subpage.getTitle()}」`;
  const restack = () => {
    const chain = chainFromPanelContent(registered);
    if (chain.length === stack.length && chain.every((entry, index) => entry === stack[index])) {
      return;
    }
    stack = chain;
    notify();
  };
  return {
    slot: createElementSlot(),
    push: (subpage, parent, opener) => {
      const sibling = registered.find((entry) => entry.parent === parent);
      if (sibling !== undefined) {
        throw new Error(
          `[FAIL-FAST] Panel「${getPanelTitle()}」pushes subpage ${name(subpage)} from ${name(parent)} while ${name(sibling.stacked.subpage)} is already open from it: a page pushes one subpage at a time`,
        );
      }
      const shownPage = stack.at(-1)?.subpage ?? null;
      const entry: RegisteredSubpage = {
        stacked: { subpage, returnFocusTo: shownPage === parent ? opener : null },
        parent,
      };
      registered = [...registered, entry];
      restack();
      return () => {
        registered = registered.filter((other) => other !== entry);
        restack();
      };
    },
    subscribe,
    getStack: () => stack,
  };
}

/** Whether a page's edits or save in flight hold its close (ask first, or stay while saving). */
export function holdsClose(unsavedChanges: UnsavedChanges): boolean {
  return unsavedChanges.isDirty || unsavedChanges.isSubmitting;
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
    const holding = [...declarations.values()].filter(({ unsavedChanges }) =>
      holdsClose(unsavedChanges),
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
 * like `PanelPageSlotsContext` by every dialog and drawer surface: an overlay opened from a panel
 * starts outside it.
 */
export const PanelHostContext = createContext<PanelHost | null>(null);

/** The subpage whose body renders here; `null` in a panel's own content and outside panels. */
export const PanelSubpageParentContext = createContext<ActiveSubpage | null>(null);
