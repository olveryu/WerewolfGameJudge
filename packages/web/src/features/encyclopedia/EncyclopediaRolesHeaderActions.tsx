/**
 * Header actions of the roles segment: the ability filter (only when the source has a
 * `tagCatalog`) and search. The binding puts them under the shell's `segmentHeaderActions.roles`.
 */
import './Encyclopedia.css';

import { IconButton } from '@/components/IconButton';
import { InkIcon } from '@/components/InkIcon';
import IconFilter from '~icons/ion/filter';

import type { EncyclopediaRoleSource } from './encyclopediaSource';
import type { EncyclopediaRolesState } from './useEncyclopediaRolesState';

/** Roles segment header actions: ability filter (optional) and search. */
export function EncyclopediaRolesHeaderActions({
  source,
  state,
}: {
  readonly source: EncyclopediaRoleSource;
  readonly state: EncyclopediaRolesState;
}) {
  return (
    <>
      {source.tagCatalog && (
        <IconButton
          label="能力筛选"
          variant="plain"
          icon={<IconFilter aria-hidden />}
          active={state.activeTag !== null}
          onClick={() => state.setTagDropdownVisible(true)}
        />
      )}
      <IconButton
        label="搜索"
        variant="plain"
        icon={state.searchVisible ? <InkIcon name="close" /> : <InkIcon name="search" />}
        onClick={state.toggleSearch}
      />
    </>
  );
}
