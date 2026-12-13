/**
 * The app's only entry to Ark's listbox (pinned by `PACKAGE_ADAPTERS` in `eslint.config.mjs`).
 * zag's listbox (1.47) owns the listbox semantics: `role="listbox"` / `role="option"`,
 * `aria-selected`, `aria-activedescendant`, arrow keys, Home / End and typeahead. Only `OptionList`
 * and `OptionRow` build on it; a pick from a list is the shared `Select`.
 */
import {
  createListCollection,
  ListboxContent,
  ListboxItem,
  ListboxLabel,
  ListboxRoot,
  useListboxItemContext,
} from '@ark-ui/react/listbox';

export const AppListbox = {
  Root: ListboxRoot,
  Label: ListboxLabel,
  Content: ListboxContent,
  Item: ListboxItem,
};

export { createListCollection, useListboxItemContext };
