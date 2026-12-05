import './RateDisclosureModal.css';

import {
  DAILY_COMPLETION_GOLDEN_PACKS,
  DAILY_LOGIN_NORMAL_PACKS,
  GAME_COMPLETION_REWARDS,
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
import { RARITY_VISUAL } from '@/config/rarityVisual';
import IconSparkles from '~icons/ion/sparkles';
import IconStar from '~icons/ion/star';

const COLUMNS: readonly Rarity[] = ['mythic', 'legendary', 'epic', 'rare', 'common'];

/** The per-game daily targets (games differ: 1 or 5); werewolf has none. */
const DAILY_TARGETS = [
  ...new Set(Object.values(GAME_COMPLETION_REWARDS).map((reward) => reward.dailyCompletionTarget)),
].toSorted((a, b) => a - b);

/** The ways to earn packs, as the engine's earning policy (`earnings.ts`) grants them. */
const PACK_SOURCES: readonly { readonly source: string; readonly packs: string }[] = [
  { source: '每局结束', packs: `普通卡包 ×${GAME_NORMAL_PACKS}` },
  { source: '每日登录', packs: `普通卡包 ×${DAILY_LOGIN_NORMAL_PACKS}` },
  { source: '升级', packs: `黄金卡包 ×${LEVEL_UP_GOLDEN_PACKS}` },
  {
    source: `当天同一游戏完成 ${DAILY_TARGETS.join(' 或 ')} 局（按游戏，狼人杀除外）`,
    packs: `黄金卡包 ×${DAILY_COMPLETION_GOLDEN_PACKS}`,
  },
  {
    source: `狼人杀 MVP（${MVP_MIN_HUMAN_PLAYERS} 名真人起）`,
    packs: `黄金卡包 ×${getMvpGoldenPacks(MVP_MIN_HUMAN_PLAYERS)}（${MVP_LARGE_GAME_HUMAN_PLAYERS} 人及以上 ×${getMvpGoldenPacks(MVP_LARGE_GAME_HUMAN_PLAYERS)}）`,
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
      size="tall"
      header={{ description: null, closeLabel: '关闭概率公示' }}
      testId="gacha-rate-modal"
    >
      <div className="rate-modal">
        <p className="rate-summary">
          每包 {PACK_SIZE} 张，包内保底：普通卡包至少 1 张{RARITY_VISUAL[PACK_FLOOR.normal].label}
          以上，黄金卡包至少 1 张{RARITY_VISUAL[PACK_FLOOR.golden].label}以上
        </p>
        <h3 className="rate-section-title">每张卡的概率</h3>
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

        <h3 className="rate-section-title">重复碎片转化</h3>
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

        <h3 className="rate-section-title">卡包获取</h3>
        <table className="rate-table rate-sources" aria-label="卡包获取">
          <tbody>
            {PACK_SOURCES.map(({ source, packs }) => (
              <tr key={source}>
                <th scope="row">{source}</th>
                <td>{packs}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </InfoSheet>
  );
}
