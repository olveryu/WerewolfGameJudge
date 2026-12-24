import './RateDisclosureModal.css';

import { GAME_REGISTRY } from '@game-judge/game-engine/games/registry';
import { GAME_TYPES, type GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import {
  DAILY_COMPLETION_GOLDEN_PACKS,
  DAILY_LOGIN_NORMAL_PACKS,
  GAME_NORMAL_PACKS,
  getItemRarity,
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

import calendar from '@/assets/journal/calendar.webp';
import trophy from '@/assets/journal/cup.svg';
import dice from '@/assets/journal/dice.svg';
import gem from '@/assets/journal/gem.svg';
import medal from '@/assets/journal/medal.webp';
import { Avatar } from '@/components/avatar/Avatar';
import { makeBuiltinAvatarUrl } from '@/components/avatar/avatarSources';
import { GameCover } from '@/components/GameCover';
import { InfoSheet } from '@/components/InfoSheet';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { INLINE_SCROLLER_CLASS } from '@/components/inlineScroller';
import { PlacedHeading } from '@/components/SectionHeading';
import { RARITY_ORDER, RARITY_VISUAL } from '@/config/rarityVisual';
import { cardBacks, sleeves } from '@/features/gacha/pack/PackBag';
import { DAILY_TARGET_SOURCE_TEXT } from '@/features/gacha/packRewardCopy';
import { gameDisplayName, gameModePresentation } from '@/games/catalog';

/**
 * Which game needs how many finishes for its daily golden pack, from each production game's
 * registered reward policy: flat games by their `dailyCompletionTarget` (catalog order within a
 * count), and games that settle on their own (werewolf) as having no daily target.
 */
function dailyTargets() {
  const byTarget = new Map<number, GameType[]>();
  const untargeted: string[] = [];
  for (const gameType of GAME_TYPES) {
    const { isProduction, rewards } = GAME_REGISTRY[gameType];
    if (!isProduction) continue;
    if (rewards.policy === 'flat') {
      const games = byTarget.get(rewards.dailyCompletionTarget) ?? [];
      games.push(gameType);
      byTarget.set(rewards.dailyCompletionTarget, games);
    } else if (rewards.policy === 'levelRoll') {
      untargeted.push(gameDisplayName(gameType));
    }
  }
  return { groups: [...byTarget].toSorted(([a], [b]) => a - b), untargeted };
}

const targets = dailyTargets();
const exampleRarity = getItemRarity('hunter');

function PackLabel({ type, count }: { readonly type: PackType; readonly count?: number }) {
  return (
    <span className="rate-pack" data-pack={type}>
      <InkWash src={sleeves[type]} />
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
            <InkWash src={dice} /> 每局结束
          </span>
          <PackLabel type="normal" count={GAME_NORMAL_PACKS} />
        </li>
        <li>
          <span>
            <InkWash src={calendar} /> 每日登录
          </span>
          <PackLabel type="normal" count={DAILY_LOGIN_NORMAL_PACKS} />
        </li>
        <li>
          <span>
            <InkWash src={medal} /> 升级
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
        {targets.groups.map(([target, games]) => (
          <div key={target} className="rate-target">
            <span className="rate-goal ink-circle">{target} 局</span>
            <ul aria-label={`${target} 局`}>
              {games.map((game) => {
                const mode = gameModePresentation(game);
                return (
                  <li key={game}>
                    <GameCover
                      className="rate-game-cover"
                      media={{ src: mode.artUrl, Icon: mode.Icon, fill: mode.coverFill }}
                    />
                    {gameDisplayName(game)}
                  </li>
                );
              })}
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
        <InkWash src={trophy} />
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
          <div className="rate-fan" aria-hidden>
            {Array.from({ length: PACK_SIZE }, (_, index) => (
              <span key={index}>
                <InkWash src={cardBacks.normal} />
                <b>{index === PACK_SIZE - 1 ? '↑' : '?'}</b>
              </span>
            ))}
          </div>
          <p>
            若 {PACK_SIZE} 张都低于保底稀有度，才会将第 {PACK_SIZE} 张提升至保底档。
          </p>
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

        <div className="rate-duplicate ink-note">
          <div className="rate-conversion" aria-hidden>
            <span className="rate-example-art">
              <Avatar userId="hunter" avatarUrl={makeBuiltinAvatarUrl('hunter')} size={64} />
            </span>
            <InkIcon name="next" />
            <InkWash src={gem} />+{SHARD_VALUES[exampleRarity]} 碎片
          </div>
          重复的{RARITY_VISUAL[exampleRarity].label}头像「猎人」会转为 {SHARD_VALUES[exampleRarity]}{' '}
          碎片。
        </div>
        <PackSources />
      </div>
    </InfoSheet>
  );
}
