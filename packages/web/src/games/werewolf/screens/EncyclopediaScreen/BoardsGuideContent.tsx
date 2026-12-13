/**
 * BoardsGuideContent — the guide's boards segment: the category drop-down, the feature tag filter,
 * search, and the board cards (browse only, no select button). Display only.
 */
import '@/features/encyclopedia/Encyclopedia.css';
import './BoardsGuideContent.css';

import {
  getRoleCard,
  PRESET_TEMPLATES,
  type PresetBoard,
  type PresetName,
  TEMPLATE_CATEGORY_LABELS,
  TemplateCategory,
} from '@game-judge/game-engine/games/werewolf/public';
import { useState } from 'react';

import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { OptionRow } from '@/components/OptionRow';
import { PickerSheet } from '@/components/PickerSheet';
import { LabeledSelect, type SelectOption } from '@/components/Select';
import { TextField } from '@/components/TextField';
import { BOARD_STRATEGY } from '@/games/werewolf/components/BoardStrategy/boardStrategyData';
import { BoardStrategyModal } from '@/games/werewolf/components/BoardStrategy/BoardStrategyModal';
import { RoleCardSimple } from '@/games/werewolf/components/RoleCardSimple';
import { BoardCard } from '@/games/werewolf/screens/BoardPickerScreen/BoardCard';
import { nextOpenBoard } from '@/games/werewolf/screens/BoardPickerScreen/useBoardPickerScreenState';
import { useBoardRolePreview } from '@/games/werewolf/screens/useBoardRolePreview';
import { TESTIDS } from '@/testids';
import IconAlbumsOutline from '~icons/ion/albums-outline';
import IconCloseCircle from '~icons/ion/close-circle';

const CATEGORIES: readonly TemplateCategory[] = [
  TemplateCategory.Classic,
  TemplateCategory.Advanced,
  TemplateCategory.Special,
  TemplateCategory.ThirdParty,
];

/** The category drop-down's values: every board, or one category. */
type CategoryFilter = 'all' | TemplateCategory;

const CATEGORY_OPTIONS: readonly SelectOption<CategoryFilter>[] = [
  { value: 'all', label: `全部 · ${PRESET_TEMPLATES.length}` },
  ...CATEGORIES.map((category) => ({
    value: category,
    label: `${TEMPLATE_CATEGORY_LABELS[category]} · ${
      PRESET_TEMPLATES.filter((template) => template.category === category).length
    }`,
  })),
];

/** Every strategy tag, by frequency (desc) then name. */
const ALL_BOARD_TAGS: readonly { readonly tag: string; readonly count: number }[] = (() => {
  const countMap = new Map<string, number>();
  for (const strategy of Object.values(BOARD_STRATEGY)) {
    for (const tag of strategy.tags) {
      countMap.set(tag, (countMap.get(tag) ?? 0) + 1);
    }
  }
  return [...countMap.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh'))
    .map(([tag, count]) => ({ tag, count }));
})();

function matchesSearchQuery(template: PresetBoard, query: string): boolean {
  if (query === '') return true;
  const lowerQuery = query.toLowerCase();
  if (template.name.toLowerCase().includes(lowerQuery)) return true;
  return template.roles.some((roleId) =>
    getRoleCard(roleId).displayName.toLowerCase().includes(lowerQuery),
  );
}

interface BoardsGuideContentProps {
  readonly searchVisible: boolean;
  readonly searchQuery: string;
  readonly setSearchQuery: (query: string) => void;
  readonly tagFilter: string | null;
  readonly setTagFilter: (tag: string | null) => void;
  readonly tagFilterDropdownVisible: boolean;
  readonly setTagFilterDropdownVisible: (visible: boolean) => void;
}

/** Boards guide content area. */
export function BoardsGuideContent({
  searchVisible,
  searchQuery,
  setSearchQuery,
  tagFilter,
  setTagFilter,
  tagFilterDropdownVisible,
  setTagFilterDropdownVisible,
}: BoardsGuideContentProps) {
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('all');
  const [expandedName, setExpandedName] = useState<PresetName | null>(null);
  const [strategyBoardName, setStrategyBoardName] = useState<PresetName | null>(null);
  const { handleRolePress, roleCardProps } = useBoardRolePreview();

  const filteredTemplates = PRESET_TEMPLATES.filter(
    (template) =>
      (activeCategory === 'all' || template.category === activeCategory) &&
      matchesSearchQuery(template, searchQuery) &&
      (tagFilter === null || BOARD_STRATEGY[template.name].tags.includes(tagFilter)),
  );

  const closeTagFilter = () => setTagFilterDropdownVisible(false);

  return (
    <div className="encyclopedia-segment-body">
      {searchVisible && (
        <div className="encyclopedia-search-slot">
          <TextField
            type="search"
            placeholder="搜索板子名/角色名"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.currentTarget.value)}
            autoFocus
            autoCorrect="off"
            enterKeyHint="search"
          />
        </div>
      )}

      <div className="encyclopedia-filter-bar">
        <LabeledSelect
          label="分类"
          name="board-category"
          data-testid={TESTIDS.boardsGuideCategorySelect}
          options={CATEGORY_OPTIONS}
          value={activeCategory}
          onChange={setActiveCategory}
        />
      </div>

      {tagFilter !== null && (
        <div className="boards-guide-active-filter">
          <Chip
            pressed
            aria-label={`清除标签筛选：${tagFilter}`}
            onClick={() => setTagFilter(null)}
          >
            {tagFilter}
            <IconCloseCircle aria-hidden />
          </Chip>
        </div>
      )}

      <PickerSheet
        open={tagFilterDropdownVisible}
        title="特色标签筛选"
        onClose={closeTagFilter}
        header={{ description: null, closeLabel: '关闭特色标签筛选' }}
      >
        <div className="encyclopedia-option-list">
          {ALL_BOARD_TAGS.map(({ tag, count }) => {
            const isActive = tagFilter === tag;
            return (
              <OptionRow
                key={tag}
                label={tag}
                count={count}
                selected={isActive}
                onPress={() => {
                  setTagFilter(isActive ? null : tag);
                  closeTagFilter();
                }}
              />
            );
          })}
        </div>
        {tagFilter !== null && (
          <Button
            variant="ghost"
            onClick={() => {
              setTagFilter(null);
              closeTagFilter();
            }}
          >
            清除筛选
          </Button>
        )}
      </PickerSheet>

      {filteredTemplates.length > 0 ? (
        <div className="encyclopedia-list">
          {filteredTemplates.map((template) => (
            <BoardCard
              key={template.name}
              template={template}
              isOpen={expandedName === template.name}
              onOpenChange={(name, open) =>
                setExpandedName((previous) => nextOpenBoard(previous, name, open))
              }
              onRolePress={handleRolePress}
              onStrategyPress={setStrategyBoardName}
            />
          ))}
        </div>
      ) : (
        <div className="encyclopedia-empty">
          <IconAlbumsOutline className="encyclopedia-empty-icon" aria-hidden />
          <p className="encyclopedia-empty-text">没有找到匹配的板子</p>
          <p className="encyclopedia-empty-hint">试试调整筛选条件</p>
        </div>
      )}

      <RoleCardSimple {...roleCardProps} />
      <BoardStrategyModal
        boardName={strategyBoardName}
        onClose={() => setStrategyBoardName(null)}
      />
    </div>
  );
}
