/**
 * Test helper for every game's assistant context contract: the context the client sends is a
 * projection of the viewer's own view model, so it can carry nothing the viewer cannot see.
 */

import { expect } from 'vitest';

type Leaf = string | number | boolean;

function leaves(value: unknown): Leaf[] {
  if (value === null || value === undefined) return [];
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return [value];
  }
  if (Array.isArray(value)) return value.flatMap(leaves);
  if (typeof value === 'object') return Object.values(value).flatMap(leaves);
  throw new Error(`[FAIL-FAST] Unexpected ${typeof value} in an assistant context`);
}

/**
 * Every leaf value of `context` is also a leaf of `viewModel` (derived counts such as the table
 * size are listed in `derived`); `hidden` names values the viewer must not see (another seat's
 * identity the view model does not show), which the context must not contain.
 */
export function expectContextProjectsViewModel(
  context: unknown,
  viewModel: unknown,
  options: { readonly derived?: readonly Leaf[]; readonly hidden?: readonly Leaf[] } = {},
): void {
  const visible = new Set<Leaf>([...leaves(viewModel), ...(options.derived ?? [])]);
  const contextLeaves = leaves(context);
  expect(contextLeaves.filter((leaf) => !visible.has(leaf))).toEqual([]);
  const hidden = new Set(options.hidden ?? []);
  expect(contextLeaves.filter((leaf) => hidden.has(leaf))).toEqual([]);
}
