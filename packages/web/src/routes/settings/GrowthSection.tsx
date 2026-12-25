/** Growth and collection figures on the settings sheet. */
import './GrowthSection.css';

import { getLevelProgress, getLevelThreshold } from '@game-judge/game-engine/product/growth';
import {
  FREE_AVATAR_IDS,
  FREE_FLAIR_IDS,
  FREE_FRAME_IDS,
  TOTAL_UNLOCKABLE_COUNT,
} from '@game-judge/game-engine/product/rewards';

import type { UserStats } from '@/features/account/services/accountApi';

/** The XP progress bar of the profile card. */
export function GrowthXpBar({ stats }: { stats: UserStats }) {
  const progress = getLevelProgress(stats.xp);
  const nextThreshold = getLevelThreshold(stats.level + 1);
  return (
    <div className="growth-xp">
      <span>成长进度</span>
      <span className="growth-xp-value">{`${stats.xp} / ${nextThreshold}`}</span>
      <progress className="growth-progress" aria-label="经验进度" max={1} value={progress} />
    </div>
  );
}

/** Count free items once even when they are also in the account's collection. */
export function unlockSummary(stats: UserStats): string {
  const unlockCount = new Set([
    ...stats.unlockedItems,
    ...FREE_AVATAR_IDS,
    ...FREE_FRAME_IDS,
    ...FREE_FLAIR_IDS,
  ]).size;

  return `${unlockCount} / ${TOTAL_UNLOCKABLE_COUNT}`;
}
