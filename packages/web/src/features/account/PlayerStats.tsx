import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { type ReactNode, Suspense, useState } from 'react';

import { NestedHeadings } from '@/components/SectionHeading';
import { OptionSelect } from '@/components/Select';
import { Spinner } from '@/components/Spinner';
import { TabList, TabPanel, Tabs } from '@/components/Tabs';
import {
  DEFAULT_GAME_ACCOUNT_STATS_GAME_TYPE,
  GAME_ACCOUNT_STATS_SECTIONS,
  gameAccountStatsSection,
} from '@/games/catalog';
import { TESTIDS } from '@/testids';

import { MatchHistory } from './MatchHistory';

const STATS_GAME_OPTIONS = GAME_ACCOUNT_STATS_SECTIONS.map((section) => ({
  value: section.gameType,
  label: section.displayName,
  media: section.media,
}));

export function PlayerStats({
  userId,
  initialGame = DEFAULT_GAME_ACCOUNT_STATS_GAME_TYPE,
  heading,
  initialTab = 'stats',
}: {
  readonly userId: string;
  readonly initialGame?: GameType;
  readonly heading?: ReactNode;
  readonly initialTab?: 'stats' | 'history';
}) {
  const [game, setGame] = useState(initialGame);
  const [tab, setTab] = useState<string>(initialTab);
  const section = gameAccountStatsSection(game);
  return (
    <>
      <div className="player-stats-head" data-page={heading === undefined || undefined}>
        {heading}
        {STATS_GAME_OPTIONS.some((option) => option.value === game) ? (
          <OptionSelect
            label="选择游戏"
            cover={heading === undefined ? section.banner : undefined}
            name="stats-game"
            data-testid={TESTIDS.settingsStatsGameSelect}
            options={STATS_GAME_OPTIONS}
            value={game}
            onChange={setGame}
          />
        ) : (
          <span>{section.displayName}</span>
        )}
      </div>
      <Tabs value={tab} onValueChange={setTab} lazy manualActivation>
        <TabList
          label="战绩类别"
          variant="seal"
          layout="wrap"
          scope="section"
          items={[
            { value: 'stats', label: '累计统计' },
            { value: 'history', label: '历史对局', testId: TESTIDS.matchHistoryTab },
          ]}
        />
        <TabPanel value="stats">
          <Suspense fallback={<Spinner label="加载战绩" />}>
            {heading === undefined ? (
              <section.Section userId={userId} />
            ) : (
              <NestedHeadings>
                <section.Section userId={userId} />
              </NestedHeadings>
            )}
          </Suspense>
        </TabPanel>
        <TabPanel value="history">
          <MatchHistory section={section} userId={userId} />
        </TabPanel>
      </Tabs>
    </>
  );
}
