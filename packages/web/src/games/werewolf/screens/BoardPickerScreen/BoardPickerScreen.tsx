/**
 * BoardPickerScreen — full-screen board picker page (first step of room creation)
 *
 * Preset template cards by category (Classic / Advanced / Special / Third-party), each with
 * name + faction stats + key differentiating role chips. The search bar filters by name and
 * role name; the role filter keeps boards holding every chosen role. The bottom "Custom"
 * entry skips presets and goes directly to the role config.
 */
import '@/games/werewolf/components/faction.css';
import './BoardPickerScreen.css';

import {
  type PresetName,
  TEMPLATE_CATEGORY_LABELS,
  TemplateCategory,
} from '@game-judge/game-engine/games/werewolf/public';
import { useState } from 'react';

import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { Disclosure } from '@/components/Disclosure';
import { IconButton } from '@/components/IconButton';
import { InkIcon } from '@/components/InkIcon';
import { PickerSheet } from '@/components/PickerSheet';
import { Pressable } from '@/components/Pressable';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SectionHeading } from '@/components/SectionHeading';
import { TextField } from '@/components/TextField';
import { BoardStrategyModal } from '@/games/werewolf/components/BoardStrategy/BoardStrategyModal';
import { RoleCardSimple } from '@/games/werewolf/components/RoleCardSimple';
import { useBoardRolePreview } from '@/games/werewolf/screens/useBoardRolePreview';
import { TESTIDS } from '@/testids';
import IconFunnel from '~icons/ion/funnel';
import IconFunnelOutline from '~icons/ion/funnel-outline';

import { BoardCard } from './BoardCard';
import { useBoardPickerScreenState } from './useBoardPickerScreenState';

/**
 * The category filter bar's order, in pairs: the bar is one line of four while it holds them,
 * else two lines of two (BoardPickerScreen.css), never three and one.
 */
const CATEGORY_TAB_PAIRS: readonly (readonly [TemplateCategory, TemplateCategory])[] = [
  [TemplateCategory.Classic, TemplateCategory.Advanced],
  [TemplateCategory.Special, TemplateCategory.ThirdParty],
];

interface BoardPickerScreenProps {
  /** Where Back goes when the picker is the first page of a directly opened flow. */
  readonly exitPath: string | null;
  readonly onSelect: (presetName: string) => void;
  readonly onCustom: (() => void) | null;
}

/** Board picker screen. */
export function BoardPickerScreen({ exitPath, onSelect, onCustom }: BoardPickerScreenProps) {
  const { handleRolePress, roleCardProps } = useBoardRolePreview();
  const state = useBoardPickerScreenState();
  const [strategyBoardName, setStrategyBoardName] = useState<PresetName | null>(null);
  const filterCount = state.selectedRoleIds.size;

  const actions = (
    <>
      <span className="board-picker-filter-button">
        <IconButton
          label="筛选角色"
          variant="plain"
          icon={
            state.filterVisible ? <IconFunnel aria-hidden /> : <IconFunnelOutline aria-hidden />
          }
          aria-pressed={state.filterVisible}
          onClick={state.toggleFilter}
        />
        {filterCount > 0 && (
          <span className="board-picker-filter-badge" aria-hidden>
            {filterCount}
          </span>
        )}
      </span>
      <IconButton
        label="搜索"
        variant="plain"
        icon={state.searchVisible ? <InkIcon name="close" /> : <InkIcon name="search" />}
        onClick={state.toggleSearch}
      />
    </>
  );
  return (
    <div
      className={exitPath === null ? undefined : 'board-picker-page'}
      data-testid={TESTIDS.boardPickerScreenRoot}
    >
      {exitPath === null ? (
        <div className="encyclopedia-header-actions">{actions}</div>
      ) : (
        <ScreenHeader title="选择板子" parentPath={exitPath}>
          {actions}
        </ScreenHeader>
      )}

      {state.searchVisible ? (
        <div className="board-picker-search-slot">
          <TextField
            type="search"
            placeholder="搜索模板或角色"
            value={state.searchQuery}
            onChange={(event) => state.setSearchQuery(event.currentTarget.value)}
            autoFocus
            autoCorrect="off"
            enterKeyHint="search"
          />
        </div>
      ) : (
        <div className="board-picker-tabs" role="group" aria-label="板子分类">
          {CATEGORY_TAB_PAIRS.map((pair) => (
            <div key={pair[0]} className="board-picker-tab-pair">
              {pair.map((category) => (
                <Pressable
                  key={category}
                  aria-pressed={state.activeCategory === category}
                  data-testid={TESTIDS.boardPickerCategoryTab(category)}
                  onClick={() => state.handleTabPress(category)}
                >
                  <span className="board-picker-index">
                    {TEMPLATE_CATEGORY_LABELS[category]}{' '}
                    <span className="board-picker-count">
                      {state.categoryCounts.get(category) ?? 0}
                    </span>
                  </span>
                </Pressable>
              ))}
            </div>
          ))}
        </div>
      )}

      <main className="board-picker-list">
        {state.sections.length === 0 ? (
          <div className="board-picker-empty">
            <InkIcon name="papers" className="ink-empty-mark" />
            <p className="board-picker-empty-text">没有匹配的模板</p>
            <Button variant="ghost" onClick={state.handleClearSearch}>
              清除搜索
            </Button>
          </div>
        ) : (
          state.sections.map((section) => (
            <section key={section.category}>
              {state.showSectionHeadings && (
                <div className="board-picker-section-head">
                  <SectionHeading tier="group">{section.title}</SectionHeading>
                </div>
              )}
              {section.data.map((template) => (
                <BoardCard
                  key={template.name}
                  template={template}
                  isOpen={state.expandedName === template.name}
                  onOpenChange={state.handleBoardOpenChange}
                  onSelect={onSelect}
                  onRolePress={handleRolePress}
                  onStrategyPress={setStrategyBoardName}
                />
              ))}
            </section>
          ))
        )}
      </main>

      {onCustom !== null && (
        <footer className="board-picker-bottom">
          <Button variant="secondary" fullWidth onClick={onCustom}>
            从零开始自定义配置
          </Button>
        </footer>
      )}

      <PickerSheet
        open={state.filterVisible}
        title="筛选角色"
        onClose={state.toggleFilter}
        header={{ description: null, closeLabel: null }}
        confirm={{
          label: '确认',
          disabled: false,
          press: { onPress: state.toggleFilter },
          secondary:
            filterCount > 0 ? { label: '清除筛选', onClick: state.handleClearFilter } : undefined,
        }}
      >
        <div className="board-picker-filter-groups">
          {state.filterGroups.map((group) => {
            const selectedInGroup = group.items.filter((item) =>
              state.selectedRoleIds.has(item.roleId),
            ).length;
            return (
              <div key={group.label} data-faction={group.faction}>
                <Disclosure
                  variant="header"
                  open={state.expandedFactions.has(group.label)}
                  onOpenChange={(open) => state.handleFactionSectionOpenChange(group.label, open)}
                  name={null}
                  testId={null}
                  header={() => (
                    <span className="board-picker-filter-section">
                      <span className="board-picker-filter-section-label">{group.label}</span>
                      <span className="board-picker-filter-section-count">
                        {selectedInGroup > 0 ? `${selectedInGroup}/` : ''}
                        {group.items.length}
                      </span>
                    </span>
                  )}
                >
                  <div className="board-picker-filter-chips">
                    {group.items.map((item) => (
                      <Chip
                        key={item.roleId}
                        tone={group.faction}
                        pressed={state.selectedRoleIds.has(item.roleId)}
                        onClick={() => state.handleToggleRole(item.roleId)}
                      >
                        {item.displayName}
                      </Chip>
                    ))}
                  </div>
                </Disclosure>
              </div>
            );
          })}
        </div>
        <p className="ink-aside">部分角色不在预设板子中，可通过“自定义配置”添加</p>
      </PickerSheet>

      <RoleCardSimple {...roleCardProps} />

      <BoardStrategyModal
        boardName={strategyBoardName}
        onClose={() => setStrategyBoardName(null)}
      />
    </div>
  );
}
