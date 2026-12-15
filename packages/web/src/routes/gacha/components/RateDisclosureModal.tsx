import './RateDisclosureModal.css';

import { GAME_REGISTRY } from '@game-judge/game-engine/games/registry';
import { GAME_TYPES } from '@game-judge/game-engine/platform/protocol/gameTypes';
import {
  DAILY_COMPLETION_GOLDEN_PACKS,
  DAILY_LOGIN_NORMAL_PACKS,
  GAME_NORMAL_PACKS,
  getMvpGoldenPacks,
  GOLDEN_RATES,
  LEVEL_UP_GOLDEN_PACKS,
  MVP_LARGE_GAME_HUMAN_PLAYERS,
  MVP_MIN_HUMAN_PLAYERS,
  NORMAL_RATES,
  PACK_FLOOR,
  PACK_SIZE,
  type Rarity,
  SHARD_VALUES,
  WELCOME_PACKS,
} from '@game-judge/game-engine/product/rewards';

import { InfoSheet } from '@/components/InfoSheet';
import { PlacedHeading } from '@/components/SectionHeading';
import { RARITY_VISUAL } from '@/config/rarityVisual';
import { DAILY_TARGET_SOURCE_TEXT } from '@/features/gacha/packRewardCopy';
import { gameDisplayName } from '@/games/catalog';
import IconSparkles from '~icons/ion/sparkles';
import IconStar from '~icons/ion/star';

const COLUMNS: readonly Rarity[] = ['mythic', 'legendary', 'epic', 'rare', 'common'];

/**
 * Which game needs how many finishes for its daily golden pack, from each production game's
 * registered reward policy: flat games by their `dailyCompletionTarget` (catalog order within a
 * count), and games that settle on their own (werewolf) as having no daily target.
 */
function dailyTargetLines(): readonly string[] {
  const byTarget = new Map<number, string[]>();
  const untargeted: string[] = [];
  for (const gameType of GAME_TYPES) {
    const { isProduction, rewards } = GAME_REGISTRY[gameType];
    if (!isProduction) continue;
    if (rewards.policy === 'flat') {
      const names = byTarget.get(rewards.dailyCompletionTarget) ?? [];
      names.push(gameDisplayName(gameType));
      byTarget.set(rewards.dailyCompletionTarget, names);
    } else if (rewards.policy === 'levelRoll') {
      untargeted.push(gameDisplayName(gameType));
    }
  }
  const lines = [...byTarget]
    .toSorted(([a], [b]) => a - b)
    .map(([target, names]) => `${target} 局：${names.join('、')}`);
  return untargeted.length === 0 ? lines : [...lines, `${untargeted.join('、')}不计`];
}

interface PackSource {
  readonly source: string;
  /** Lines under the source naming its terms. */
  readonly details?: readonly string[];
  readonly packs: string;
}

/** The ways to earn packs, as the engine's earning policy (`earnings.ts`) grants them. */
const PACK_SOURCES: readonly PackSource[] = [
  { source: '每局结束', packs: `普通卡包 ×${GAME_NORMAL_PACKS}` },
  { source: '每日登录', packs: `普通卡包 ×${DAILY_LOGIN_NORMAL_PACKS}` },
  { source: '升级', packs: `黄金卡包 ×${LEVEL_UP_GOLDEN_PACKS}` },
  {
    source: DAILY_TARGET_SOURCE_TEXT,
    details: dailyTargetLines(),
    packs: `黄金卡包 ×${DAILY_COMPLETION_GOLDEN_PACKS}`,
  },
  {
    source: `狼人杀 MVP（${MVP_MIN_HUMAN_PLAYERS} 名真人起）`,
    packs: `黄金卡包 ×${getMvpGoldenPacks(MVP_MIN_HUMAN_PLAYERS)} · ${MVP_LARGE_GAME_HUMAN_PLAYERS} 人及以上 ×${getMvpGoldenPacks(MVP_LARGE_GAME_HUMAN_PLAYERS)}`,
  },
  {
    source: '新账号',
    packs: `普通卡包 ×${WELCOME_PACKS.normalPacks} · 黄金卡包 ×${WELCOME_PACKS.goldenPacks}`,
  },
];

interface RateDisclosureModalProps {
  open: boolean;
  onClose: () => void;
}

function RarityHeaderRow() {
  return (
    <tr>
      <td />
      {COLUMNS.map((rarity) => (
        <th key={rarity} scope="col" style={{ color: RARITY_VISUAL[rarity].color }}>
          {RARITY_VISUAL[rarity].label}
        </th>
      ))}
    </tr>
  );
}

/** The per-card rates of each pack, the shard conversion, the pack sources and the pack floor. */
export function RateDisclosureModal({ open, onClose }: RateDisclosureModalProps) {
  return (
    <InfoSheet
      open={open}
      title="概率公示"
      onClose={onClose}
      height="expandable"
      header={{ description: null, closeLabel: '关闭概率公示' }}
      testId="gacha-rate-modal"
    >
      <div className="rate-modal">
        <p className="rate-summary">
          每包 {PACK_SIZE} 张，包内保底：普通卡包至少 1 张{RARITY_VISUAL[PACK_FLOOR.normal].label}
          以上，黄金卡包至少 1 张{RARITY_VISUAL[PACK_FLOOR.golden].label}以上
        </p>
        <PlacedHeading className="rate-section-title">每张卡的概率</PlacedHeading>
        <table className="rate-table" aria-label="每张卡的概率">
          <thead>
            <RarityHeaderRow />
          </thead>
          <tbody>
            <tr>
              <th scope="row">
                <IconSparkles aria-hidden className="rate-row-icon" />
                普通卡包
              </th>
              {COLUMNS.map((rarity) => (
                <td key={rarity}>{NORMAL_RATES[rarity]}%</td>
              ))}
            </tr>
            <tr data-golden="true">
              <th scope="row">
                <IconStar aria-hidden className="rate-row-icon" />
                黄金卡包
              </th>
              {COLUMNS.map((rarity) => (
                <td key={rarity}>{GOLDEN_RATES[rarity]}%</td>
              ))}
            </tr>
          </tbody>
        </table>

        <PlacedHeading className="rate-section-title">重复碎片转化</PlacedHeading>
        <table className="rate-table" aria-label="重复碎片转化">
          <thead>
            <RarityHeaderRow />
          </thead>
          <tbody>
            <tr>
              <th scope="row">碎片</th>
              {COLUMNS.map((rarity) => (
                <td key={rarity}>{SHARD_VALUES[rarity]}</td>
              ))}
            </tr>
          </tbody>
        </table>

        <PlacedHeading className="rate-section-title">卡包获取</PlacedHeading>
        {/* A container: below its width each source stacks over its packs (`responsive-table`). */}
        <div className="rate-sources-region">
          <table className="rate-table rate-sources" aria-label="卡包获取">
            <tbody>
              {PACK_SOURCES.map(({ source, details, packs }) => (
                <tr key={source}>
                  <th scope="row">
                    {source}
                    {details?.map((line) => (
                      <span key={line} className="rate-source-detail">
                        {line}
                      </span>
                    ))}
                  </th>
                  <td>{packs}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </InfoSheet>
  );
}
