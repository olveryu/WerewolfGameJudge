import { fireEvent, screen, waitFor, within } from '@testing-library/react';

/** Any bound queries (`screen`, `within(…)`) that can find by role. */
type Queries = Pick<typeof screen, 'getByRole'>;

/**
 * The shared drop-down's trigger (`Select`): a button named by its label, then the picked value
 * (or the placeholder).
 */
export function selectTrigger(queries: Queries, label: string): HTMLElement {
  return queries.getByRole('button', { name: new RegExp(`^${label} `) });
}

/**
 * The value the trigger shows: the picked value's label, or the placeholder. It is the element
 * naming the trigger after its label (`aria-labelledby`), not the trigger's whole text, which in a
 * fitted trigger also holds every label laid out unseen for its width.
 */
export function selectedText(queries: Queries, label: string): string | null {
  const trigger = selectTrigger(queries, label);
  const valueId = trigger.getAttribute('aria-labelledby')?.split(' ')[1];
  if (valueId === undefined) throw new Error(`the drop-down ${label} names no shown value`);
  const value = document.getElementById(valueId);
  if (value === null) throw new Error(`the drop-down ${label} lost its shown value`);
  return value.textContent;
}

/** Opens the drop-down labelled `label` and returns its list (the sheet's listbox). */
export async function openSelect(queries: Queries, label: string): Promise<HTMLElement> {
  fireEvent.click(selectTrigger(queries, label));
  return screen.findByRole('listbox');
}

/** Opens the drop-down labelled `label`, picks the row named `option`, and waits for it to close. */
export async function pickSelectOption(
  queries: Queries,
  label: string,
  option: string,
): Promise<void> {
  const list = await openSelect(queries, label);
  fireEvent.click(within(list).getByRole('option', { name: option }));
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
}

/** The labels of an open list's rows, in order. */
export function optionLabels(list: HTMLElement): (string | null)[] {
  return within(list)
    .getAllByRole('option')
    .map((option) => option.textContent);
}

/**
 * Opens the drop-down labelled `label`, picks the row for `value` (its `data-value`, for a list whose
 * labels come from data the test does not own), and waits for it to close.
 */
export async function pickSelectValue(
  queries: Queries,
  label: string,
  value: string,
): Promise<void> {
  const list = await openSelect(queries, label);
  const row = within(list)
    .getAllByRole('option')
    .find((option) => option.dataset.value === value);
  if (row === undefined) throw new Error(`the drop-down ${label} offers no ${value}`);
  fireEvent.click(row);
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
}
