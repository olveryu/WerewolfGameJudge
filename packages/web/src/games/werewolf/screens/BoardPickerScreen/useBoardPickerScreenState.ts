/**
 * useBoardPickerScreenState — state hook for BoardPickerScreen
 *
 * Search / category / role filter / expand-collapse. Navigation belongs to the config flow.
 */
import {
  Faction,
  PRESET_TEMPLATES,
  type PresetName,
  type RoleId,
  TemplateCategory,
} from '@game-judge/game-engine/games/werewolf/public';
import { useState } from 'react';

import {
  FACTION_COLOR_MAP,
  type FactionColorKey,
  filterTemplates,
  getDistinctiveRoles,
  groupTemplatesByCategory,
} from '@/games/werewolf/screens/ConfigScreen/configHelpers';

const FILTER_FACTIONS: readonly { readonly key: Faction; readonly label: string }[] = [
  { key: Faction.Wolf, label: '狼人' },
  { key: Faction.God, label: '神职' },
  { key: Faction.Villager, label: '村民' },
  { key: Faction.Special, label: '第三方' },
];

interface FilterGroup {
  readonly label: string;
  readonly faction: FactionColorKey;
  readonly items: ReturnType<typeof getDistinctiveRoles>;
}

/** Role filter chips: every distinctive preset role, grouped by faction. */
const FILTER_GROUPS: readonly FilterGroup[] = (() => {
  const distinctiveRoles = getDistinctiveRoles(PRESET_TEMPLATES);
  return FILTER_FACTIONS.flatMap(({ key, label }) => {
    const items = distinctiveRoles.filter((role) => role.faction === key);
    return items.length > 0 ? [{ label, faction: FACTION_COLOR_MAP[key], items }] : [];
  });
})();

function setMembership<T>(set: ReadonlySet<T>, member: T, isMember: boolean): ReadonlySet<T> {
  const next = new Set(set);
  if (isMember) next.add(member);
  else next.delete(member);
  return next;
}

function toggleSetMember<T>(set: ReadonlySet<T>, member: T): ReadonlySet<T> {
  const next = new Set(set);
  if (next.has(member)) next.delete(member);
  else next.add(member);
  return next;
}

/**
 * The one open board of a list after the reader opens or closes `name`: opening a card closes the
 * card open before; closing a card that is no longer the open one changes nothing.
 */
export function nextOpenBoard(
  current: PresetName | null,
  name: PresetName,
  open: boolean,
): PresetName | null {
  if (open) return name;
  return current === name ? null : current;
}

/** Board picker screen state hook. */
export function useBoardPickerScreenState() {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchVisible, setSearchVisible] = useState(false);
  const [activeCategory, setActiveCategory] = useState<TemplateCategory | null>(
    TemplateCategory.Classic,
  );
  const [expandedName, setExpandedName] = useState<PresetName | null>(null);
  const [filterVisible, setFilterVisible] = useState(false);
  const [selectedRoleIds, setSelectedRoleIds] = useState<ReadonlySet<RoleId>>(new Set());
  const [expandedFactions, setExpandedFactions] = useState<ReadonlySet<string>>(new Set());

  // ── Data pipeline ──
  const filtered = filterTemplates(PRESET_TEMPLATES, searchQuery);
  const roleFiltered =
    selectedRoleIds.size === 0
      ? filtered
      : filtered.filter((template) => {
          const roleSet = new Set<RoleId>(template.roles);
          return [...selectedRoleIds].every((roleId) => roleSet.has(roleId));
        });
  const allSections = groupTemplatesByCategory(roleFiltered);
  const categoryCounts = new Map<TemplateCategory, number>(
    allSections.map((section) => [section.category, section.data.length]),
  );
  const sections =
    activeCategory === null
      ? allSections
      : allSections.filter((section) => section.category === activeCategory);

  return {
    // State
    searchQuery,
    setSearchQuery,
    searchVisible,
    activeCategory,
    expandedName,
    filterVisible,
    selectedRoleIds,
    expandedFactions,
    // Computed
    filterGroups: FILTER_GROUPS,
    categoryCounts,
    sections,
    /**
     * Category headings show where several categories are listed: 全部 (no tab pressed) and
     * search results; under one pressed tab the heading would repeat the chip.
     */
    showSectionHeadings: activeCategory === null || searchVisible,
    // Handlers
    toggleSearch: () => {
      if (searchVisible) setSearchQuery('');
      setSearchVisible(!searchVisible);
    },
    handleClearSearch: () => setSearchQuery(''),
    handleTabPress: (category: TemplateCategory) =>
      setActiveCategory((prev) => (prev === category ? null : category)),
    handleBoardOpenChange: (name: PresetName, open: boolean) =>
      setExpandedName((prev) => nextOpenBoard(prev, name, open)),
    toggleFilter: () => setFilterVisible((prev) => !prev),
    handleToggleRole: (roleId: RoleId) =>
      setSelectedRoleIds((prev) => toggleSetMember(prev, roleId)),
    handleClearFilter: () => setSelectedRoleIds(new Set()),
    handleFactionSectionOpenChange: (label: string, open: boolean) =>
      setExpandedFactions((prev) => setMembership(prev, label, open)),
  };
}
