/**
 * The bag's printed face (skin, wordmark, moon and portrait, foot), shared by the pack opening
 * (`PackReveal`) and the gacha page's stack of unopened packs, so both are one bag.
 */
import './PackReveal.css';

import { PACK_SIZE } from '@game-judge/game-engine/product/rewards';

import { InkIcon } from '@/components/InkIcon';
import { RolePortrait } from '@/components/RolePortrait';

import type { PackLook } from './packLook';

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
        <svg className="pack-moon" viewBox="0 0 200 200">
          <circle className="pack-moon-disc" cx="100" cy="77" r="57" />
          <g className="pack-moon-landscape">
            <path
              d="M-12 114 18 86 25 91 56 60 79 83 98 72 127 101 164 55 175 72 181 68 213 111 171 96 129 121 48 111 12 121Z"
              opacity=".5"
            />
            <path d="M-14 148 20 113 39 122 75 84 122 128 158 98 171 106 185 89 214 136 172 129 104 158 23 138Z" />
            <path d="M-6 157 73 153 47 158ZM113 144 210 142 178 147ZM61 38Q69 35 74 42 76 34 90 33L74 46ZM116 58Q122 54 129 61 134 52 145 54L129 65Z" />
          </g>
          <g className="pack-moon-brush" fill="none" strokeWidth="2">
            <path d="M39 105C12 17 134-16 164 63M159 46Q144 24 111 17M49 42Q30 67 32 91" />
            <path d="m-9 124 32-31 13 7 19-18m93 2 20-22 24 36 14 3" />
          </g>
        </svg>
        <span className="pack-portrait">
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
export function PackSkin({ strip = false }: { readonly strip?: boolean }) {
  return (
    <>
      <div className="pack-print" />
      <div className="pack-crimp" data-edge="top" />
      {!strip && <div className="pack-crimp" data-edge="bottom" />}
      <div className="pack-frame" />
      <span className="pack-tearmark" aria-hidden>
        沿此撕开 <InkIcon name="next" />
      </span>
    </>
  );
}
