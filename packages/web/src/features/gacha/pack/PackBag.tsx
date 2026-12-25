/**
 * The bag's printed face (skin, wordmark, moon and portrait, foot), shared by the pack opening
 * (`PackReveal`) and the gacha page's stack of unopened packs, so both are one bag.
 */
import './PackReveal.css';

import { PACK_SIZE } from '@game-judge/game-engine/product/rewards';

import goldenSleeve from '@/assets/journal/golden.webp';
import goldenBack from '@/assets/journal/golden-back.webp';
import normalSleeve from '@/assets/journal/normal.webp';
import normalBack from '@/assets/journal/normal-back.webp';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { RolePortrait } from '@/components/RolePortrait';

import type { PackLook } from './packLook';

export const sleeves = { normal: normalSleeve, golden: goldenSleeve };
export const cardBacks = { normal: normalBack, golden: goldenBack };

/** The unopened bag's accessible title. */
export function packName(look: PackLook): string {
  return look.packType === 'golden' ? '黄金卡包' : '卡包';
}

/** The print is shared by the unopened stack and its matching tear animation. */
export function PackPrint({ look }: { readonly look: PackLook }) {
  const golden = look.packType === 'golden';
  return (
    <>
      <span className="pack-wordmark" aria-hidden>
        {look.gameName}
      </span>
      <span className="pack-variant" aria-hidden>
        {golden ? '鎏金藏帖' : '月夜藏帖'}
      </span>
      <div className="pack-mascot" aria-hidden>
        <span className="pack-cover-portrait">
          <RolePortrait image={look.portrait} size="fill" />
        </span>
      </div>
      <div className="pack-foot" aria-hidden>
        <span className="pack-pool">{golden ? '黄金' : '普通'}</span>
        <span>一封 · {PACK_SIZE} 张</span>
      </div>
    </>
  );
}

/** The bag's printed skin: the bag and its torn strip wear the same one. */
export function PackSkin({
  type,
  strip = false,
}: {
  readonly type: PackLook['packType'];
  readonly strip?: boolean;
}) {
  return (
    <>
      <InkWash src={sleeves[type]} className="pack-print" />
      <div className="pack-crimp" data-edge="top" />
      {!strip && <div className="pack-crimp" data-edge="bottom" />}
      <div className="pack-frame" />
      <span className="pack-tearmark" aria-hidden>
        沿此撕开 <InkIcon name="next" />
      </span>
    </>
  );
}
