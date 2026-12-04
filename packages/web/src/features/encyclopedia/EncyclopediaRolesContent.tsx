/**
 * Shared encyclopedia "roles" segment: faction filter tabs, the ability tag filter (when the
 * source has a `tagCatalog`), search, the two-column role grid and the role detail sheet. The
 * shell's binding owns the state and passes it in.
 */
import './Encyclopedia.css';

import type { ReactNode } from 'react';

import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { OptionRow } from '@/components/OptionRow';
import { PickerSheet } from '@/components/PickerSheet';
import { SectionHeading } from '@/components/SectionHeading';
import { TextField } from '@/components/TextField';
import { useOverlayContent } from '@/components/useOverlayContent';
import { RoleIntroSheet } from '@/features/room/components/RoleIntroSheet';
import { TESTIDS } from '@/testids';
import IconSearch from '~icons/ion/search';

import { EncyclopediaRoleListItem } from './EncyclopediaRoleListItem';
import type { EncyclopediaRoleEntry, EncyclopediaRoleSource } from './encyclopediaSource';
import type { EncyclopediaRolesState } from './useEncyclopediaRolesState';

/** Renders a game-owned action under the role introduction card (the werewolf AI pill). */
export type EncyclopediaRoleDetailExtra = (
  entry: EncyclopediaRoleEntry,
  onClose: () => void,
) => ReactNode;

function findSelectedEntry(source: EncyclopediaRoleSource, roleId: string | null) {
  if (roleId === null) return null;
  const entry = source.roles.find((candidate) => candidate.id === roleId);
  if (entry === undefined) throw new Error(`[Encyclopedia] Unknown role: ${roleId}`);
  return entry;
}

/** Roles segment content. */
export function EncyclopediaRolesContent({
  source,
  state,
  roleDetailExtra,
}: {
  readonly source: EncyclopediaRoleSource;
  readonly state: EncyclopediaRolesState;
  /** Game-owned action under the role introduction card. */
  readonly roleDetailExtra?: EncyclopediaRoleDetailExtra;
}) {
  const tagCatalog = source.tagCatalog;
  const selectedEntry = useOverlayContent(findSelectedEntry(source, state.selectedRoleId));

  return (
    <div className="encyclopedia-segment-body">
      {state.searchVisible && (
        <div className="encyclopedia-search-slot">
          <TextField
            type="search"
            placeholder="搜索角色名/技能"
            value={state.searchQuery}
            onChange={(event) => state.setSearchQuery(event.currentTarget.value)}
            autoFocus
            autoCorrect="off"
            enterKeyHint="search"
          />
        </div>
      )}

      <div className="encyclopedia-filter-bar" role="group" aria-label="阵营筛选">
        {source.factionGroups.map((group) => (
          <Chip
            key={group.key}
            pressed={state.activeFilter === group.key}
            data-testid={TESTIDS.encyclopediaFactionTab(group.key)}
            onClick={() => state.handleFactionChange(group.key)}
          >
            {group.label} · {state.getTabCount(group.key)}
          </Chip>
        ))}
      </div>

      {tagCatalog && (
        <PickerSheet
          open={state.tagDropdownVisible}
          title="能力筛选"
          onClose={() => state.setTagDropdownVisible(false)}
          header={{ description: null, closeLabel: '关闭能力筛选' }}
        >
          <div className="encyclopedia-option-list">
            {tagCatalog.map((tag) => {
              const isActive = state.activeTag === tag.key;
              const count = state.getTagCount(tag.key);
              if (count === 0 && !isActive) return null;
              return (
                <OptionRow
                  key={tag.key}
                  label={tag.label}
                  count={count > 0 ? count : undefined}
                  selected={isActive}
                  testId={TESTIDS.encyclopediaTagFilter(tag.key)}
                  onPress={() => state.handleTagPress(tag.key)}
                />
              );
            })}
          </div>
          {state.activeTag !== null && (
            <Button
              variant="ghost"
              onClick={() => {
                state.setActiveTag(null);
                state.setTagDropdownVisible(false);
              }}
            >
              清除筛选
            </Button>
          )}
        </PickerSheet>
      )}

      {state.totalCount > 0 ? (
        <div className="encyclopedia-list">
          {state.sections.map((section) => (
            <section key={section.key} aria-label={section.title}>
              <div className="encyclopedia-section-head">
                <SectionHeading level={2}>{section.title}</SectionHeading>
              </div>
              <div className="encyclopedia-grid">
                {section.entries.map((entry) => (
                  <EncyclopediaRoleListItem
                    key={entry.id}
                    entry={entry}
                    onPress={state.handleRolePress}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="encyclopedia-empty">
          <IconSearch className="encyclopedia-empty-icon" aria-hidden />
          <p className="encyclopedia-empty-text">没有找到匹配的角色</p>
          <p className="encyclopedia-empty-hint">试试调整筛选条件</p>
        </div>
      )}

      {selectedEntry.content !== null && (
        <EncyclopediaRoleIntro
          open={selectedEntry.open}
          onExitComplete={selectedEntry.onExitComplete}
          entry={selectedEntry.content}
          onClose={state.handleCloseDetail}
          extra={roleDetailExtra}
        />
      )}
    </div>
  );
}

/** An encyclopedia entry in the shared role introduction: ability tags and the English name ride on the card. */
function EncyclopediaRoleIntro({
  open,
  onExitComplete,
  entry,
  onClose,
  extra,
}: {
  readonly open: boolean;
  readonly onExitComplete: () => void;
  readonly entry: EncyclopediaRoleEntry;
  readonly onClose: () => void;
  readonly extra: EncyclopediaRoleDetailExtra | undefined;
}) {
  const tags = entry.tags ?? [];
  return (
    <RoleIntroSheet
      open={open}
      onExitComplete={onExitComplete}
      role={{
        id: entry.id,
        name: entry.displayName,
        alignment: entry.factionColorKey,
        portrait: entry.detailPortrait,
        factionName: entry.factionLabel,
        description: entry.structuredFields.length > 0 ? entry.structuredFields : entry.description,
      }}
      onClose={onClose}
      subtitle={entry.subtitle}
      tags={
        tags.length > 0 && (
          <div className="encyclopedia-detail-tags">
            {tags.map((tag) => (
              <span key={tag.key} className="encyclopedia-detail-tag" data-color-key={tag.colorKey}>
                {tag.label}
              </span>
            ))}
          </div>
        )
      }
      footer={extra?.(entry, onClose)}
    />
  );
}
