/**
 * The bag's printed face (skin, wordmark, moon and portrait, foot), shared by the pack opening
 * (`PackReveal`) and the gacha page's stack of unopened packs, so both are one bag.
 */
import './PackReveal.css';

import { PACK_SIZE } from '@game-judge/game-engine/product/rewards';

import { RolePortrait } from '@/components/RolePortrait';

import type { PackLook } from './packLook';

/** Publishes `look`'s bag colours (its palette, the golden pack's gold) on a `.pack` element. */
export function applyPackLook(pack: HTMLElement, look: PackLook): void {
  const golden = look.packType === 'golden';
  const moon = golden ? 'gold-moon' : `${look.palette}-moon`;
  const vars: Readonly<Record<string, string>> = {
    '--pack-skin': `var(--gacha-pack-${look.palette}-skin)`,
    '--pack-deep': `var(--gacha-pack-${look.palette}-deep)`,
    '--pack-accent': golden
      ? 'var(--gacha-pack-gold-text)'
      : `var(--gacha-pack-${look.palette}-accent)`,
    '--pack-moon-1': `var(--gacha-pack-${moon}-1)`,
    '--pack-moon-2': `var(--gacha-pack-${moon}-2)`,
    '--pack-moon-3': `var(--gacha-pack-${moon}-3)`,
    '--pack-wordmark-chars': String([...look.gameName].length),
  };
  for (const [name, value] of Object.entries(vars)) pack.style.setProperty(name, value);
}

/** The pack's spoken and printed name. */
export function packName(look: PackLook): string {
  return look.packType === 'golden' ? '黄金卡包' : '卡包';
}

/** The print over the skin: the game's wordmark, the variant, the moon with its portrait, the foot. */
export function PackPrint({
  look,
  gradientId,
}: {
  readonly look: PackLook;
  readonly gradientId: string;
}) {
  const variant = look.packType === 'golden' ? '黄金' : '月夜';
  return (
    <>
      <span className="pack-wordmark" aria-hidden>
        {look.gameName}
      </span>
      <span className="pack-variant" aria-hidden>
        {variant}
      </span>
      <div className="pack-mascot" aria-hidden>
        <svg className="pack-moon" viewBox="0 0 200 200">
          <defs>
            <radialGradient id={`${gradientId}-moon`} cx=".42" cy=".38" r=".62">
              <stop offset="0" className="pack-moon-stop-1" />
              <stop offset=".7" className="pack-moon-stop-2" />
              <stop offset="1" className="pack-moon-stop-3" />
            </radialGradient>
            <radialGradient id={`${gradientId}-halo`} r=".5">
              <stop offset=".55" className="pack-halo-stop" stopOpacity=".35" />
              <stop offset="1" className="pack-halo-stop" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="100" cy="86" r="96" fill={`url(#${gradientId}-halo)`} />
          <circle cx="100" cy="86" r="66" fill={`url(#${gradientId}-moon)`} />
          <g className="pack-moon-craters">
            <circle cx="82" cy="70" r="9" />
            <circle cx="124" cy="104" r="12" />
            <circle cx="118" cy="62" r="5" />
            <circle cx="90" cy="114" r="5" />
          </g>
        </svg>
        <span className="pack-portrait">
          <RolePortrait image={look.portrait} size="fill" />
        </span>
      </div>
      <div className="pack-foot" aria-hidden>
        <span>{packName(look)}</span>
        <span>{PACK_SIZE} 张</span>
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
      <div className="pack-gold-frame" />
      <div className="pack-gloss" />
      <span className="pack-tearmark" aria-hidden>
        沿此撕开 →
      </span>
    </>
  );
}
