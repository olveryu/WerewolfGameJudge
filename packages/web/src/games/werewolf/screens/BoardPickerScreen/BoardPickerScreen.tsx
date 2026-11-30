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
  TEMPLATE_CATEGORY_LABELS,
  TemplateCategory,
} from '@game-judge/game-engine/games/werewolf/public';
import { useState } from 'react';

import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { IconButton } from '@/components/IconButton';
import { PickerSheet } from '@/components/PickerSheet';
import { Pressable } from '@/components/Pressable';
import { ScreenHeader } from '@/components/ScreenHeader';
import { TextField } from '@/components/TextField';
import { BoardStrategyModal } from '@/games/werewolf/components/BoardStrategy/BoardStrategyModal';
import { RoleCardSimple } from '@/games/werewolf/components/RoleCardSimple';
import { useBoardRolePreview } from '@/games/werewolf/screens/useBoardRolePreview';
import { TESTIDS } from '@/testids';
import { useViewportWidth } from '@/utils/useViewportWidth';
import IconChevronDown from '~icons/ion/chevron-down';
import IconChevronUp from '~icons/ion/chevron-up';
import IconClose from '~icons/ion/close';
import IconCreateOutline from '~icons/ion/create-outline';
import IconFunnel from '~icons/ion/funnel';
import IconFunnelOutline from '~icons/ion/funnel-outline';
import IconSearch from '~icons/ion/search';

import { BoardCard, estimateMaxChips } from './BoardCard';
import { useBoardPickerScreenState } from './useBoardPickerScreenState';

/** Tab order for category filter bar */
const CATEGORY_TABS: readonly TemplateCategory[] = [
  TemplateCategory.Classic,
  TemplateCategory.Advanced,
  TemplateCategory.Special,
  TemplateCategory.ThirdParty,
];

interface BoardPickerScreenProps {
  /** Where Back goes when the picker is the first page of a directly opened flow. */
  readonly exitPath: string | null;
  readonly onSelect: (presetName: string) => void;
  readonly onCustom: (() => void) | null;
}

/** Board picker screen. */
export function BoardPickerScreen({ exitPath, onSelect, onCustom }: BoardPickerScreenProps) {
  const maxChips = estimateMaxChips(useViewportWidth());
  const { handleRolePress, roleCardProps } = useBoardRolePreview();
  const state = useBoardPickerScreenState();
  const [strategyBoardName, setStrategyBoardName] = useState<string | null>(null);
  const filterCount = state.selectedRoleIds.size;

  const actions = (
    <>
      <span className="board-picker-filter-button">
        <IconButton
          label="筛选角色"
          icon={
            state.filterVisible ? <IconFunnel aria-hidden /> : <IconFunnelOutline aria-hidden />
          }
          active={filterCount > 0}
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
        icon={state.searchVisible ? <IconClose aria-hidden /> : <IconSearch aria-hidden />}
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
          {CATEGORY_TABS.map((category) => (
            <Chip
              key={category}
              pressed={state.activeCategory === category}
              data-testid={TESTIDS.boardPickerCategoryTab(category)}
              onClick={() => state.handleTabPress(category)}
            >
              {TEMPLATE_CATEGORY_LABELS[category]} {state.categoryCounts.get(category) ?? 0}
            </Chip>
          ))}
        </div>
      )}

      <main className="board-picker-list">
        {state.sections.length === 0 ? (
          <div className="board-picker-empty">
            <p className="board-picker-empty-text">没有匹配的模板</p>
            <Button variant="ghost" onClick={state.handleClearSearch}>
              清除搜索
            </Button>
          </div>
        ) : (
          state.sections.map((section, index) => (
            <section key={section.category} aria-label={section.title}>
              <h2
                className="board-picker-section-header"
                data-tone={index % 2 === 0 ? 'god' : 'warning'}
              >
                {section.title}
              </h2>
              {section.data.map((template) => (
                <BoardCard
                  key={template.name}
                  template={template}
                  isExpanded={state.expandedName === template.name}
                  onToggleExpand={state.handleToggleExpand}
                  onSelect={onSelect}
                  onRolePress={handleRolePress}
                  onStrategyPress={setStrategyBoardName}
                  maxChips={maxChips}
                />
              ))}
            </section>
          ))
        )}
      </main>

      {onCustom !== null && (
        <footer className="board-picker-bottom">
          <Button variant="ghost" fullWidth onClick={onCustom}>
            <IconCreateOutline aria-hidden />
            从零开始自定义配置
          </Button>
        </footer>
      )}

      {state.filterVisible && (
        <PickerSheet
          title="筛选角色"
          onClose={state.toggleFilter}
          header={{ description: null, closeLabel: null }}
          confirm={{
            label: '确认',
            disabled: false,
            onConfirm: state.toggleFilter,
            secondary:
              filterCount > 0 ? { label: '清除筛选', onClick: state.handleClearFilter } : undefined,
          }}
        >
          <div className="board-picker-filter-groups">
            {state.filterGroups.map((group) => {
              const isSectionExpanded = state.expandedFactions.has(group.label);
              const selectedInGroup = group.items.filter((item) =>
                state.selectedRoleIds.has(item.roleId),
              ).length;
              return (
                <div key={group.label} data-faction={group.faction}>
                  <Pressable
                    pressFeedback="face"
                    fullWidth
                    aria-expanded={isSectionExpanded}
                    onClick={() => state.handleToggleFactionSection(group.label)}
                  >
                    <span className="board-picker-filter-section">
                      <span className="board-picker-filter-section-label">{group.label}</span>
                      <span className="board-picker-filter-section-count">
                        {selectedInGroup > 0 ? `${selectedInGroup}/` : ''}
                        {group.items.length}
                      </span>
                      {isSectionExpanded ? (
                        <IconChevronUp aria-hidden />
                      ) : (
                        <IconChevronDown aria-hidden />
                      )}
                    </span>
                  </Pressable>
                  {isSectionExpanded && (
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
                  )}
                </div>
              );
            })}
          </div>
          <p className="board-picker-filter-hint">部分角色不在预设板子中，可通过“自定义配置”添加</p>
        </PickerSheet>
      )}

      <RoleCardSimple {...roleCardProps} />

      <BoardStrategyModal
        boardName={strategyBoardName}
        onClose={() => setStrategyBoardName(null)}
      />
    </div>
  );
}
