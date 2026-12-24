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
  type PackType,
  SHARD_VALUES,
  WELCOME_PACKS,
} from '@game-judge/game-engine/product/rewards';
import { useId } from 'react';

import { InfoSheet } from '@/components/InfoSheet';
import { InkIcon } from '@/components/InkIcon';
import { InkSketch } from '@/components/InkSketch';
import { INLINE_SCROLLER_CLASS } from '@/components/inlineScroller';
import { PlacedHeading } from '@/components/SectionHeading';
import { RARITY_ORDER, RARITY_VISUAL } from '@/config/rarityVisual';
import { DAILY_TARGET_SOURCE_TEXT } from '@/features/gacha/packRewardCopy';
import { gameDisplayName } from '@/games/catalog';

/**
 * Which game needs how many finishes for its daily golden pack, from each production game's
 * registered reward policy: flat games by their `dailyCompletionTarget` (catalog order within a
 * count), and games that settle on their own (werewolf) as having no daily target.
 */
function dailyTargets() {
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
  return { groups: [...byTarget].toSorted(([a], [b]) => a - b), untargeted };
}

const targets = dailyTargets();

function PackLabel({ type, count }: { readonly type: PackType; readonly count?: number }) {
  return (
    <span className="rate-pack" data-pack={type}>
      <svg
        viewBox="0 0 64 84"
        aria-hidden
        stroke="var(--color-text)"
        strokeWidth="2"
        strokeLinejoin="round"
      >
        <g transform="rotate(6 31 42)">
          <path
            fill="var(--color-background)"
            d="M5 6 12 8 18 5 24 7 31 4 37 6 44 3 50 5 57 3 55 75 48 74 43 77 36 75 31 78 24 76 17 79 12 77 6 79Z"
          />
          <path
            fill={type === 'golden' ? 'var(--color-text)' : 'currentColor'}
            d="M6 16 56 13 55 66 6 69Z"
          />
          <path d="M8 11 53 8M10 73 52 70M12 10v5m6-5v4m6-5v5m6-5v4m6-5v5m6-6v6m6-5v4" />
          <g
            stroke={type === 'golden' ? 'var(--color-warning)' : 'var(--color-background)'}
            fill="none"
          >
            <path d="M7 20 52 17 52 61 9 65Z" />
            <circle cx="30" cy="38" r="15" />
            <path
              strokeWidth="3"
              d="M15 46 22 34 26 38 32 27 44 44 31 41 23 46ZM20 51l17-2M30 56l11-2"
            />
          </g>
        </g>
      </svg>
      {type === 'golden' ? '黄金卡包' : '普通卡包'}
      {count !== undefined && <strong> ×{count}</strong>}
    </span>
  );
}

function PackSources() {
  return (
    <>
      <PlacedHeading className="rate-section-title ink-underline">卡包获取</PlacedHeading>
      <ul className="rate-list" aria-label="卡包获取">
        <li>
          <span>
            <InkIcon name="flag" /> 每局结束
          </span>
          <PackLabel type="normal" count={GAME_NORMAL_PACKS} />
        </li>
        <li>
          <span>
            <InkIcon name="sun" /> 每日登录
          </span>
          <PackLabel type="normal" count={DAILY_LOGIN_NORMAL_PACKS} />
        </li>
        <li>
          <span>
            <InkIcon name="medal" /> 升级
          </span>
          <PackLabel type="golden" count={LEVEL_UP_GOLDEN_PACKS} />
        </li>
      </ul>
      <section className="rate-daily">
        <div className="rate-pair">
          <PlacedHeading className="rate-floor-title">每日挑战</PlacedHeading>
          <PackLabel type="golden" count={DAILY_COMPLETION_GOLDEN_PACKS} />
        </div>
        <strong>{DAILY_TARGET_SOURCE_TEXT}</strong>
        {targets.groups.map(([target, names]) => (
          <div key={target} className="rate-target">
            <span className="ink-number">{target} 局</span>
            <ul aria-label={`${target} 局`}>
              {names.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </div>
        ))}
        {targets.untargeted.length > 0 && (
          <p className="ink-aside">{targets.untargeted.join('、')}不计入每日局数。</p>
        )}
      </section>
      <PlacedHeading className="rate-section-title ink-underline">新账号</PlacedHeading>
      <div className="ink-card rate-pair" role="group" aria-label="新账号">
        <PackLabel type="normal" count={WELCOME_PACKS.normalPacks} />
        <PackLabel type="golden" count={WELCOME_PACKS.goldenPacks} />
      </div>
      <div className="rate-honor">
        <InkSketch motif="trophy" />
        <div>
          <PlacedHeading className="rate-section-title">狼人杀 MVP</PlacedHeading>
          按开局时的真人玩家人数发放
        </div>
      </div>
      <ul className="ink-card rate-list rate-tiers" aria-label="狼人杀 MVP">
        <li>
          <span>
            <InkIcon name="group" /> {MVP_MIN_HUMAN_PLAYERS}–{MVP_LARGE_GAME_HUMAN_PLAYERS - 1}{' '}
            名真人
          </span>
          <PackLabel type="golden" count={getMvpGoldenPacks(MVP_MIN_HUMAN_PLAYERS)} />
        </li>
        <li>
          <span>
            <InkIcon name="group" /> {MVP_LARGE_GAME_HUMAN_PLAYERS} 名真人及以上
          </span>
          <PackLabel type="golden" count={getMvpGoldenPacks(MVP_LARGE_GAME_HUMAN_PLAYERS)} />
        </li>
      </ul>
      <p className="ink-aside">
        两档不叠加。少于 {MVP_MIN_HUMAN_PLAYERS} 名真人时，无 MVP 卡包奖励。
      </p>
    </>
  );
}

interface RateDisclosureModalProps {
  open: boolean;
  onClose: () => void;
}

/** The per-card rates of each pack, the shard conversion, the pack sources and the pack floor. */
export function RateDisclosureModal({ open, onClose }: RateDisclosureModalProps) {
  const ratesTitleId = useId();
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
        <div className="ink-note rate-floor">
          <PlacedHeading className="rate-floor-title">每包 {PACK_SIZE} 张 · 包内保底</PlacedHeading>
          <ul className="rate-list" aria-label="包内保底">
            {(['normal', 'golden'] as const).map((type) => (
              <li key={type}>
                <PackLabel type={type} />
                <span>
                  至少 1 张<strong>{RARITY_VISUAL[PACK_FLOOR[type]].label}以上</strong>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <PlacedHeading id={ratesTitleId} className="rate-section-title ink-underline">
          单卡概率与重复碎片
        </PlacedHeading>
        <div
          className={INLINE_SCROLLER_CLASS}
          role="group"
          aria-labelledby={ratesTitleId}
          tabIndex={0}
        >
          <table className="rate-table rate-by-tier" aria-label="每张卡的概率与重复碎片转化">
            <thead>
              <tr>
                <th scope="col">稀有度</th>
                <th scope="col">
                  <InkIcon name="spark" className="rate-row-icon" />
                  普通卡包
                </th>
                <th scope="col" data-golden>
                  <InkIcon name="star" className="rate-row-icon" />
                  黄金卡包
                </th>
                <th scope="col">重复碎片</th>
              </tr>
            </thead>
            <tbody>
              {RARITY_ORDER.map((rarity) => (
                <tr key={rarity}>
                  <th scope="row" style={{ '--rarity-color': RARITY_VISUAL[rarity].color }}>
                    {RARITY_VISUAL[rarity].label}
                  </th>
                  <td>{NORMAL_RATES[rarity]}%</td>
                  <td data-golden>{GOLDEN_RATES[rarity]}%</td>
                  <td>{SHARD_VALUES[rarity]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <PackSources />
      </div>
    </InfoSheet>
  );
}
