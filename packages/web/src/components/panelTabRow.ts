import { createContext } from 'react';

/**
 * A PanelDialog's tab row (docs/DESIGN.md「浮层」): the fixed row under the heading where
 * `PanelDialogTabBar` places the panel's own tab bar. A store rather than state: the row mounting
 * re-renders only the tab bar, never the panel and its dialog root.
 */
export interface TabRow {
  readonly attach: (element: HTMLDivElement | null) => void;
  readonly subscribe: (onChange: () => void) => () => void;
  readonly getElement: () => HTMLDivElement | null;
}

export function createTabRow(): TabRow {
  let element: HTMLDivElement | null = null;
  const listeners = new Set<() => void>();
  return {
    attach: (next) => {
      if (next === element) return;
      element = next;
      for (const listener of listeners) listener();
    },
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    getElement: () => element,
  };
}

/**
 * The tab row of the PanelDialog whose body renders here; `null` anywhere else. Every dialog
 * surface (`AppDialog.Content`) resets it to `null`, so a dialog opened inside a panel's body
 * never reaches the outer panel's row, and the placed tab bar resets it for its own `TabList`.
 */
export const PanelTabRowContext = createContext<TabRow | null>(null);
