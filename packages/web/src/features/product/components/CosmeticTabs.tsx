import type { Rarity, RewardType } from '@game-judge/game-engine/product/rewards';

import { LabeledSelect, type SelectOption } from '@/components/Select';
import { TabList } from '@/components/Tabs';
import { RARITY_ORDER, RARITY_VISUAL } from '@/config/rarityVisual';
import { TESTIDS } from '@/testids';

/** A cosmetic category of the appearance and unlocks pages. */
export type CosmeticTab = 'avatar' | 'frame' | 'flair' | 'nameStyle' | 'effect' | 'seatAnimation';

export type RarityFilter = 'all' | Rarity;

/** The reward type each category lists. */
export const REWARD_TYPE_OF_COSMETIC_TAB = {
  avatar: 'avatar',
  frame: 'frame',
  flair: 'seatFlair',
  nameStyle: 'nameStyle',
  effect: 'roleRevealEffect',
  seatAnimation: 'seatAnimation',
} as const satisfies Readonly<Record<CosmeticTab, RewardType>>;

const COSMETIC_TABS: readonly { readonly key: CosmeticTab; readonly label: string }[] = [
  { key: 'avatar', label: '头像' },
  { key: 'frame', label: '框' },
  { key: 'flair', label: '装饰' },
  { key: 'nameStyle', label: '名字' },
  { key: 'effect', label: '宠物' },
  { key: 'seatAnimation', label: '入座' },
];

const RARITY_FILTERS: readonly SelectOption<RarityFilter>[] = [
  { value: 'all', label: '全部' },
  ...RARITY_ORDER.map((rarity) => ({ value: rarity, label: RARITY_VISUAL[rarity].label })),
];

/** Resolve a category and its shared display label. */
export function cosmeticTab(value: string) {
  const tab = COSMETIC_TABS.find((item) => item.key === value);
  if (tab === undefined) throw new Error(`[FAIL-FAST] Unknown cosmetic tab: ${value}`);
  return tab;
}

/** Resolve a value emitted by the category list. */
export function parseCosmeticTab(value: string): CosmeticTab {
  return cosmeticTab(value).key;
}

/** Category tabs; render inside a `Tabs` whose value is the active `CosmeticTab`. */
export function CosmeticTabList({
  activeTab,
  value,
  onChange,
}: {
  readonly activeTab: CosmeticTab;
  readonly value: RarityFilter;
  readonly onChange: (filter: RarityFilter) => void;
}) {
  return (
    <>
      <TabList
        label="外观分类"
        variant="seal"
        layout="wrap"
        items={COSMETIC_TABS.map((tab) => ({
          value: tab.key,
          label: tab.label,
          testId: TESTIDS.cosmeticTab(tab.key),
        }))}
      />
      <LabeledSelect
        section={cosmeticTab(activeTab).label}
        label="稀有度"
        name="rarity"
        data-testid={TESTIDS.raritySelect}
        options={RARITY_FILTERS}
        value={value}
        onChange={onChange}
      />
    </>
  );
}
