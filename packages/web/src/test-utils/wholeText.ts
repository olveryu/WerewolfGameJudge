import type { MatcherFunction } from '@testing-library/react';

/**
 * Finds prose by its whole text when `WholeTermsText` splits it into spans (a 「quoted」 name, a
 * seat's 「N号」 in its own non-wrapping span). Matches the innermost element holding exactly that
 * text, so an ancestor wrapping only that element is not counted again.
 */
export function wholeText(text: string): MatcherFunction {
  return (_content, element) =>
    element !== null &&
    element.textContent === text &&
    [...element.children].every((child) => child.textContent !== text);
}
