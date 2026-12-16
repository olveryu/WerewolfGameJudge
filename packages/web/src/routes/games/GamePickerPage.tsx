import './GamePickerPage.css';

import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';

import { Pressable } from '@/components/Pressable';
import { ScreenHeader } from '@/components/ScreenHeader';
import { TabList, TabPanel, Tabs } from '@/components/Tabs';
import { gameConfigCreatePath, gameGuidePath } from '@/features/navigation/model/gamePaths';
import { type ClientGameModeOption, GAME_CREATE_OPTIONS, GAME_MODE_OPTIONS } from '@/games/catalog';
import type { GameHomeTier } from '@/games/model/GameHome';
import { TESTIDS } from '@/testids';
import { assetLog } from '@/utils/logger';

const TIER_TABS: readonly { readonly tier: GameHomeTier; readonly label: string }[] = [
  { tier: 'main', label: '主游戏' },
  { tier: 'mini', label: '小游戏' },
];

function parseTier(value: string): GameHomeTier {
  const tab = TIER_TABS.find((item) => item.tier === value);
  if (tab === undefined) throw new Error(`[FAIL-FAST] Unknown game tier tab: ${value}`);
  return tab.tier;
}

type PickerPurpose = 'create' | 'guide';

const PURPOSE_TITLE: Record<PickerPurpose, string> = {
  create: '创建游戏',
  guide: '选择游戏图鉴',
};

function readPurpose(value: string | null): PickerPurpose {
  if (value === 'create' || value === 'guide') return value;
  throw new Error(`Unsupported game picker purpose "${String(value)}"`);
}

/**
 * How a tier lays out its games: the main games as full-width cover cards, the mini games as a
 * two-column grid of cover tiles.
 */
const TIER_LAYOUT: Record<GameHomeTier, 'card' | 'tile'> = {
  main: 'card',
  mini: 'tile',
};

/**
 * The game's cover. `priority` marks the page's largest first paint (the first main card), the
 * one image fetched at high priority; the mini tab opens after a tap, past the first paint.
 */
function GameCover({ option, priority }: { option: ClientGameModeOption; priority: boolean }) {
  const { Icon } = option;
  if (option.artUrl === undefined) {
    return (
      <span
        className="picker-cover picker-cover-fallback"
        aria-hidden="true"
        style={{ '--picker-cover-fill': option.coverFill }}
      >
        <Icon aria-hidden />
      </span>
    );
  }
  return (
    <span className="picker-cover" aria-hidden="true">
      <img
        crossOrigin="anonymous"
        src={option.artUrl}
        alt=""
        decoding="async"
        fetchPriority={priority ? 'high' : undefined}
        onError={() => {
          assetLog.warn('游戏选择页封面加载失败', {
            gameType: option.gameType,
            url: option.artUrl,
          });
        }}
      />
    </span>
  );
}

function GameOption({
  option,
  layout,
  priority,
  onSelect,
}: {
  option: ClientGameModeOption;
  layout: 'card' | 'tile';
  priority: boolean;
  onSelect: () => void;
}) {
  return (
    <Pressable
      pressFeedback="face"
      fullWidth
      data-testid={TESTIDS.gameModePickerOption(option.gameType)}
      onClick={onSelect}
    >
      <span className={`picker-option picker-option-${layout}`}>
        <GameCover option={option} priority={priority} />
        <span className="picker-option-copy">
          <span className="picker-option-title">{option.displayName}</span>
          <span className="picker-option-subtitle">{option.subtitle}</span>
        </span>
      </span>
    </Pressable>
  );
}

/**
 * Game picker opened from Home. One tab per tier shows all of that tier's games, each as its
 * cover with its name and one line of subtitle; the whole cover is the target.
 */
export function GamePickerPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const purpose = readPurpose(searchParams.get('purpose'));
  const [tier, setTier] = useState<GameHomeTier>('main');

  const select = (option: ClientGameModeOption) => {
    void navigate(
      purpose === 'create'
        ? gameConfigCreatePath(option.gameType)
        : gameGuidePath(option.gameType, null),
    );
  };

  const options = purpose === 'create' ? GAME_CREATE_OPTIONS : GAME_MODE_OPTIONS;
  const tierOptions = options.filter((option) => option.tier === tier);
  const layout = TIER_LAYOUT[tier];

  return (
    <main className="picker" data-testid={TESTIDS.gameModePickerModal}>
      <ScreenHeader title={PURPOSE_TITLE[purpose]} />
      <div className="picker-body">
        <Tabs value={tier} onValueChange={(value) => setTier(parseTier(value))}>
          <div className="picker-tabs">
            <TabList
              label="游戏分类"
              variant="segmented"
              items={TIER_TABS.map(({ tier: tabTier, label }) => ({
                value: tabTier,
                label,
                testId: TESTIDS.gameModePickerTab(tabTier),
              }))}
            />
          </div>
          <TabPanel value={tier}>
            <div className={`picker-options-${layout}`}>
              {tierOptions.map((option, index) => (
                <GameOption
                  key={option.gameType}
                  option={option}
                  layout={layout}
                  priority={tier === 'main' && index === 0}
                  onSelect={() => select(option)}
                />
              ))}
            </div>
          </TabPanel>
        </Tabs>
      </div>
    </main>
  );
}
