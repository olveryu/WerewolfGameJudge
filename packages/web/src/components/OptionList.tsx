import './OptionList.css';

import { type ReactNode, type RefObject, useLayoutEffect, useMemo } from 'react';

import { AppListbox, createListCollection } from '@/components/AppListbox';
import { OptionRow } from '@/components/OptionRow';
import type { SelectOption } from '@/components/Select';
import { scrollRowIntoSheet, sheetScrollerOf } from '@/components/sheetScroll';
import { TESTIDS } from '@/testids';
import { log } from '@/utils/logger';

const selectLog = log.extend('Select');

/** The row zag reports for a highlighted option; one that was never rendered is a program error. */
function rowOf(element: HTMLElement | null, name: string, index: number): HTMLElement {
  if (element === null) {
    selectLog.error('Highlighted row missing', { field: name, index });
    throw new Error(`[FAIL-FAST] Select「${name}」highlighted a row that is not rendered`);
  }
  return element;
}

/**
 * Before the first paint of an opening sheet, centres the picked row in the sheet's scrolling
 * body, so the sheet slides in already on it (a last row ends at the bottom). Nothing is picked
 * (a placeholder): the list stays at its top.
 */
function useCenterSelectedOnOpen(
  listRef: RefObject<HTMLDivElement | null>,
  value: string | null,
  name: string,
) {
  useLayoutEffect(() => {
    if (value === null) return;
    const list = listRef.current;
    if (list === null) {
      selectLog.error('List not mounted on open', { field: name });
      throw new Error(`[FAIL-FAST] Select「${name}」list is not mounted`);
    }
    const row = list.querySelector<HTMLElement>('[aria-selected="true"]');
    if (row === null) {
      selectLog.error('Selected row missing on open', { field: name, value });
      throw new Error(`[FAIL-FAST] Select「${name}」opened without its selected row ${value}`);
    }
    scrollRowIntoSheet(sheetScrollerOf(row), row, 'center');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on opening: the sheet mounts the list each time it opens (`lazyMount`, `unmountOnExit`)
  }, []);
}

/**
 * The one list a pick sheet shows a single choice in (the shared `Select`'s sheet), on Ark's
 * listbox. A press or Enter / Space on a row picks it (`onPick`); on the picked row it keeps the
 * value (`onKeep`), as a native select fires no change for the same value. Both arrive through
 * one `onValueChange`: with `deselectable`, the picked row toggles to no value, which here means
 * keep; the value is controlled, so the list never shows nothing picked. `look` is closed: the
 * grouped card is the only look.
 */
export function OptionList<V extends string>({
  look,
  listRef,
  label,
  name,
  options,
  renderLabel,
  value,
  onPick,
  onKeep,
  testId,
}: {
  readonly look: 'grouped';
  readonly listRef: RefObject<HTMLDivElement | null>;
  /** The list's accessible name: the sheet's title. */
  readonly label: string;
  /** Names the field in a fail-fast error and in the log. */
  readonly name: string;
  readonly options: readonly SelectOption<V>[];
  /** Rich visual label; the plain option label remains available to typeahead. */
  readonly renderLabel?: (option: SelectOption<V>) => ReactNode;
  readonly value: V | null;
  readonly onPick: (value: string) => void;
  readonly onKeep: () => void;
  readonly testId?: string;
}) {
  // zag's listbox reads '' as no value: that row would get no highlight, no active descendant and
  // no arrow-key stop.
  if (options.some((option) => option.value === '')) {
    throw new Error(`[FAIL-FAST] Select「${name}」option value must not be empty`);
  }
  const collection = useMemo(
    () =>
      createListCollection({
        items: [...options],
        itemToValue: (option) => option.value,
        itemToString: (option) => option.label,
      }),
    [options],
  );
  useCenterSelectedOnOpen(listRef, value, name);
  return (
    <AppListbox.Root
      collection={collection}
      selectionMode="single"
      deselectable
      value={value === null ? [] : [value]}
      // The listbox only focuses on opening (Content takes focus without moving the highlight),
      // so the highlight starts on the picked row for `aria-activedescendant` to name it.
      defaultHighlightedValue={value}
      // The sheet's body scrolls, not the list zag would scroll.
      scrollToIndexFn={({ index, getElement }) => {
        const row = rowOf(getElement(), name, index);
        scrollRowIntoSheet(sheetScrollerOf(row), row, 'nearest');
      }}
      onValueChange={({ value: next }) => {
        const [picked] = next;
        if (picked === undefined) onKeep();
        else onPick(picked);
      }}
      className="option-list"
    >
      <AppListbox.Label className="visually-hidden">{label}</AppListbox.Label>
      <AppListbox.Content ref={listRef} className="option-list-content" data-look={look}>
        {options.map((option) => (
          <OptionRow
            key={option.value}
            option={option}
            look={look}
            label={renderLabel ? renderLabel(option) : option.label}
            media={option.media}
            testId={testId === undefined ? undefined : TESTIDS.selectOption(testId, option.value)}
          />
        ))}
      </AppListbox.Content>
    </AppListbox.Root>
  );
}
