/**
 * The fields that raise a soft keyboard when focused: text areas, editable content and the
 * text-like input types (an input without a type is text). A checkbox, radio, range, button,
 * colour or file picker raises none, nor does a segmented choice's hidden radio.
 */
const TEXT_ENTRY_INPUTS =
  "textarea, input:is(:not([type]), [type='text'], [type='search'], [type='email'], [type='tel'], [type='url'], [type='number'], [type='password'])";

/** Whether focus on `element` raises the soft keyboard. */
export function isTextEntry(element: Element): boolean {
  return (
    (element instanceof HTMLElement && element.isContentEditable) ||
    element.matches(TEXT_ENTRY_INPUTS)
  );
}
