/**
 * Shared encyclopedia "roles" segment: the faction drop-down, the ability tag filter (when the
 * source has a `tagCatalog`), search, the responsive role grid and the role detail sheet. The
 * shell's binding owns the state and passes it in.
 */
import './Encyclopedia.css';

import { Button } from '@/components/Button';
import { InkIcon } from '@/components/InkIcon';
import { OptionRow } from '@/components/OptionRow';
import { PickerSheet } from '@/components/PickerSheet';
import { PlacedHeading } from '@/components/SectionHeading';
import { LabeledSelect } from '@/components/Select';
import { TextField } from '@/components/TextField';
import { useOverlayContent } from '@/components/useOverlayContent';
import {
  type IntroActions,
  type RevealTextDetail,
  ROLE_INTRO_TEST_IDS,
  RoleIntroDialog,
} from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { TESTIDS } from '@/testids';

import { EncyclopediaRoleListItem } from './EncyclopediaRoleListItem';
import type { EncyclopediaRoleEntry, EncyclopediaRoleSource } from './encyclopediaSource';
import type { EncyclopediaRolesState } from './useEncyclopediaRolesState';

/** The game's keys on a role's introduction beside 关闭 (the werewolf AI 攻略, or none). */
export type EncyclopediaRoleIntroActions = (
  entry: EncyclopediaRoleEntry,
  onClose: () => void,
) => IntroActions;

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
  roleIntroActions,
}: {
  readonly source: EncyclopediaRoleSource;
  readonly state: EncyclopediaRolesState;
  readonly roleIntroActions: EncyclopediaRoleIntroActions;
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

      <div className="encyclopedia-filter-bar">
        <LabeledSelect
          label="阵营"
          name="faction"
          data-testid={TESTIDS.encyclopediaFactionSelect}
          options={[
            { value: 'all', label: `全部 · ${state.getFactionCount('all')}` },
            ...source.factionGroups.map((group) => ({
              value: group.key,
              label: `${group.label} · ${state.getFactionCount(group.key)}`,
            })),
          ]}
          value={state.activeFilter}
          onChange={state.selectFaction}
        />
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
            <section key={section.key}>
              <div className="encyclopedia-section-head">
                <PlacedHeading className="ink-section-title encyclopedia-section-title">
                  {section.title}
                </PlacedHeading>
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
          <InkIcon name="book" className="ink-empty-mark" />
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
          actions={roleIntroActions}
        />
      )}
    </div>
  );
}

function textDetail(label: string, value: RevealTextDetail['value']): RevealTextDetail {
  return { kind: 'text', label, value, valueTestId: null, emphasis: 'plain' };
}

/** The left column: the faction, then the English name and the ability tags where the game has them. */
function entryDetails(entry: EncyclopediaRoleEntry): readonly RevealTextDetail[] {
  const tags = entry.tags ?? [];
  return [
    textDetail('阵营', entry.factionLabel),
    ...(entry.subtitle === undefined ? [] : [textDetail('英文名', entry.subtitle)]),
    ...(tags.length === 0
      ? []
      : [
          textDetail(
            '能力',
            tags.map((tag) => tag.label),
          ),
        ]),
  ];
}

/** An encyclopedia entry as a role introduction: the shared identity card's `intro` entry. */
function EncyclopediaRoleIntro({
  open,
  onExitComplete,
  entry,
  onClose,
  actions,
}: {
  readonly open: boolean;
  readonly onExitComplete: () => void;
  readonly entry: EncyclopediaRoleEntry;
  readonly onClose: () => void;
  readonly actions: EncyclopediaRoleIntroActions;
}) {
  return (
    <RoleIntroDialog
      open={open}
      onExitComplete={onExitComplete}
      intro={{
        role: { name: entry.displayName, description: entry.structuredFields },
        background: entry.revealBackground,
        face: {
          kind: 'role',
          portrait: entry.detailPortrait,
          details: entryDetails(entry),
          news: null,
        },
      }}
      gameType={entry.revealBackground.gameType}
      actions={actions(entry, onClose)}
      onClose={onClose}
      testIds={ROLE_INTRO_TEST_IDS}
    />
  );
}
