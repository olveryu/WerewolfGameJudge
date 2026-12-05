/**
 * The multi-draw's card pack (docs/gacha-system-design.md §7.6, approved prototype v4): the pack appears the moment the draw is
 * asked for, is torn open by a drag along its crimped top (or a tap / Enter / Space, which plays
 * the same tear), and deals its cards into a 2-1-2 spread that is the result page itself. Cards
 * tilt under the finger once landed. Everything is DOM with CSS 3D and Web Animations, moving
 * only transform and opacity; the stage never depends on WebGL.
 *
 * The draw is confirmed before any card shows: a pack torn before the results return waits open,
 * and the skip key lands the cards at once. Reduced motion keeps the tap but fades instead of
 * flying. Animations are never caught: a failure reaches the error boundary.
 */
import './PackReveal.css';

import { PITY_THRESHOLD } from '@game-judge/game-engine/product/rewards';
import type { KeyboardEvent, PointerEvent } from 'react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import { AppDialog } from '@/components/AppDialog';
import { Button } from '@/components/Button';
import { RolePortrait } from '@/components/RolePortrait';
import { RARITY_VISUAL, rarityStarLabel } from '@/config/rarityVisual';
import { applyPackPalette } from '@/features/gacha/gachaPalette';
import { REWARD_TYPE_LABELS } from '@/features/gacha/rewardTypeLabels';
import type { DrawResultItem } from '@/features/gacha/services/gachaApi';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import { getRewardDisplayName } from '@/features/product/model/rewardDisplayName';
import { usePrefersReducedMotion } from '@/scene/usePrefersReducedMotion';
import { TESTIDS } from '@/testids';
import { gachaLog } from '@/utils/logger';

import { dropShreds, scatterAsh } from './packAsh';
import { PackCardArt } from './PackCardArt';
import {
  dealEndMs,
  PACK_TIMELINE,
  type PackPlacement,
  placeCards,
  rarityRank,
} from './packChoreography';
import { PACK_EASE_DROP, PACK_EASE_OUT, PACK_EASE_STRIP, PACK_SPRING } from './packEasing';
import { cardColorOf, type PackLook, type PackPool, pickPackLook } from './packLook';
import { playPackSound } from './packSound';
import { type PackGeometry, packGeometry, tearFrame } from './packTear';
import { useCardTilt } from './useCardTilt';

/** Only the seal's band (the top 26% of the bag, down to just under its seal) tears under a drag. */
const TEAR_BAND = 0.26;
/** A drag counts once it has moved this far; less is a tap. */
const DRAG_SLOP_PX = 6;
/** Released past half way, the tear finishes itself. */
const TEAR_FINISH_AT = 0.5;
/** Two shreds fall each time the tear passes another step. */
const SHRED_STEP = 0.14;
const LEGENDARY_RANK = rarityRank('legendary');

type OpenVia = 'tear' | 'tap' | 'key' | 'skip';
/** What the player has done to the pack; dealing and landing also wait on the draw. */
type HeldStage = 'sealed' | 'tearing' | 'torn' | 'landed';
type Stage = HeldStage | 'dealing';

interface PackRevealProps {
  readonly open: boolean;
  readonly onExitComplete: () => void;
  readonly pool: PackPool;
  /** The pack's card count (the draw's count, known before the results). */
  readonly count: number;
  /** The confirmed results; null while the draw is in flight. */
  readonly results: readonly DrawResultItem[] | null;
  /** The draw shown again after 收下 (查看抽奖结果): the cards are landed from the start. */
  readonly reopened: boolean;
  readonly productUi: ClientProductUi;
  /** The cards have landed (the result page is showing). */
  readonly onLanded: () => void;
  /** 收下, or a close once the results are in. */
  readonly onClose: () => void;
}

/**
 * The pack's spoken name. Only a full pack (`PITY_THRESHOLD` draws, one pity cycle) is sure to
 * hold a pity-tier card; a smaller pack, drawn with the last few tickets, promises nothing.
 */
function packLabel(pool: PackPool, count: number): string {
  const name = pool === 'golden' ? '打开黄金卡包' : '打开卡包';
  if (count !== PITY_THRESHOLD) return `${name}：${count} 张`;
  return `${name}：${count} 张，至少 1 张${pool === 'golden' ? '史诗' : '稀有'}以上`;
}

/**
 * Which side of the spread a card lies on. The cards overlap toward the middle, so a card's own
 * marks (保底, NEW / ◆) sit on its outer edge, where no neighbour covers them.
 */
function slotSide(x: number): 'left' | 'centre' | 'right' {
  if (x < 0) return 'left';
  return x > 0 ? 'right' : 'centre';
}

function cardLabel(item: DrawResultItem, name: string): string {
  const parts = [
    name,
    `${RARITY_VISUAL[item.rarity].label}${REWARD_TYPE_LABELS[item.rewardType]}`,
    ...(item.isPityTriggered ? ['保底'] : []),
    item.isDuplicate ? `已拥有，碎片加 ${item.shardsAwarded}` : '新获得',
  ];
  return parts.join('，');
}

function slotTransform(
  placement: PackPlacement,
  index: number,
  cardWidth: number,
  cardHeight: number,
) {
  const slot = placement.slots[index];
  if (slot === undefined) throw new Error(`[FAIL-FAST] Card ${index} has no slot`);
  return `translate(${slot.x * cardWidth}px, ${slot.y * cardHeight}px) rotate(${slot.rot}deg)`;
}

function element<T extends Element>(ref: { readonly current: T | null }, what: string): T {
  if (ref.current === null) throw new Error(`[FAIL-FAST] Pack ${what} is not mounted`);
  return ref.current;
}

export function PackReveal({
  open,
  onExitComplete,
  pool,
  count,
  results,
  reopened,
  productUi,
  onLanded,
  onClose,
}: PackRevealProps) {
  const gradientId = useId();
  const reducedMotion = usePrefersReducedMotion();
  // Picked once, when the pack appears and before the draw returns; it never changes after.
  const [look] = useState<PackLook>(() => pickPackLook(pool));
  const [held, setStage] = useState<HeldStage>(() =>
    reopened && results !== null ? 'landed' : 'sealed',
  );
  const [skipRequested, setSkipRequested] = useState(false);
  // A torn pack deals once the draw is confirmed; a skipped one lands then instead.
  const stage: Stage =
    held === 'torn' && results !== null ? (skipRequested ? 'landed' : 'dealing') : held;

  const rootRef = useRef<HTMLDivElement>(null);
  const packRef = useRef<HTMLDivElement>(null);
  const swayRef = useRef<HTMLDivElement>(null);
  const bagRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const stripEdgeRef = useRef<SVGPolylineElement>(null);
  const slitRef = useRef<SVGPolygonElement>(null);
  const slitBackRef = useRef<SVGPolylineElement>(null);
  const slitFrontRef = useRef<SVGPolylineElement>(null);
  const leakRef = useRef<SVGEllipseElement>(null);
  const leakStopRef = useRef<SVGStopElement>(null);
  const tearSvgRef = useRef<SVGSVGElement>(null);
  const lightRef = useRef<HTMLDivElement>(null);
  const floorRef = useRef<HTMLDivElement>(null);
  const cardsRef = useRef<HTMLDivElement>(null);
  const keyRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const glareRefs = useRef<(HTMLDivElement | null)[]>([]);

  const geometryRef = useRef<PackGeometry | null>(null);
  const tearPeakRef = useRef(0);
  const dragRef = useRef<{
    inBand: boolean;
    left: number;
    width: number;
    x0: number;
    y0: number;
    moved: boolean;
    sounded: boolean;
  } | null>(null);
  const animationsRef = useRef<Animation[]>([]);
  // The tear's frame loop and the landing timer; both stop when the cards land or the pack leaves.
  const frameRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const openedAtRef = useRef<number | null>(null);
  const viaRef = useRef<OpenVia>('tap');

  const placement = results === null ? null : placeCards(results.map((item) => item.rarity));
  const nameOf = (item: DrawResultItem): string =>
    getRewardDisplayName(productUi, item.rewardType, item.rewardId);
  const layerOf = (index: number): number => {
    const layer = placement?.layers[index];
    if (layer === undefined) throw new Error(`[FAIL-FAST] Card ${index} has no layer`);
    return layer;
  };

  const track = (animation: Animation): Animation => {
    animationsRef.current.push(animation);
    return animation;
  };

  const drawTear = (p: number): void => {
    const geometry = geometryRef.current;
    if (geometry === null)
      throw new Error('[FAIL-FAST] Pack tear drawn before the pack was measured');
    const frame = tearFrame(geometry, p);
    const bag = element(bagRef, 'bag');
    const strip = element(stripRef, 'strip');
    bag.style.setProperty('--pack-bag-clip', frame.bag);
    const svg = element(tearSvgRef, 'tear');
    if (frame.strip === null || frame.slit === null) {
      strip.dataset['torn'] = 'false';
      svg.dataset['torn'] = 'false';
      return;
    }
    strip.dataset['torn'] = 'true';
    svg.dataset['torn'] = 'true';
    strip.style.setProperty('--pack-strip-clip', frame.strip.clip);
    strip.style.setProperty('--pack-strip-origin', frame.strip.origin);
    strip.style.setProperty('--pack-strip-transform', frame.strip.transform);
    strip.style.setProperty('--pack-strip-brightness', frame.strip.brightness.toFixed(3));
    element(stripEdgeRef, 'strip edge').setAttribute('points', frame.strip.edge);
    element(slitRef, 'slit').setAttribute('points', frame.slit.fill);
    element(slitBackRef, 'slit back').setAttribute('points', frame.slit.back);
    element(slitFrontRef, 'slit front').setAttribute('points', frame.slit.front);
    const leak = element(leakRef, 'leak');
    const { glow } = frame.slit;
    leak.setAttribute('cx', glow.cx.toFixed(1));
    leak.setAttribute('cy', glow.cy.toFixed(1));
    leak.setAttribute('rx', glow.rx.toFixed(1));
    leak.setAttribute('ry', glow.ry.toFixed(1));
    element(leakStopRef, 'leak stop').setAttribute('stop-opacity', glow.opacity.toFixed(2));
  };

  const advanceTear = (p: number): void => {
    const previous = tearPeakRef.current;
    const peak = Math.max(previous, p);
    tearPeakRef.current = peak;
    drawTear(peak);
    const geometry = geometryRef.current;
    if (geometry !== null && Math.floor(peak / SHRED_STEP) > Math.floor(previous / SHRED_STEP)) {
      const root = element(rootRef, 'stage').getBoundingClientRect();
      const pack = element(packRef, 'pack').getBoundingClientRect();
      dropShreds(
        element(rootRef, 'stage'),
        pack.left - root.left + peak * geometry.width,
        pack.top - root.top + geometry.seal - 2,
        2,
      );
    }
  };

  useLayoutEffect(() => {
    const stageRoot = element(rootRef, 'stage');
    applyPackPalette(stageRoot);
    if (stage === 'landed') return;
    const pack = element(packRef, 'pack');
    geometryRef.current = packGeometry(pack.offsetWidth, pack.offsetHeight);
    drawTear(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- measured once on mount: the tear's geometry belongs to the pack as it first appeared
  }, []);

  const finishTear = (): void => {
    setStage('tearing');
    const from = tearPeakRef.current;
    const duration = PACK_TIMELINE.tearBase + (1 - from) * PACK_TIMELINE.tearSpan;
    let startedAt: number | null = null;
    const step = (now: number) => {
      startedAt ??= now;
      const k = Math.min((now - startedAt) / duration, 1);
      const eased = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      advanceTear(from + (1 - from) * eased);
      if (k < 1) frameRef.current = requestAnimationFrame(step);
      else {
        frameRef.current = null;
        flyStrip();
      }
    };
    frameRef.current = requestAnimationFrame(step);
  };

  const flyStrip = (): void => {
    const strip = element(stripRef, 'strip');
    const turned = getComputedStyle(strip).transform;
    track(
      strip.animate(
        [
          { transform: turned, opacity: 1 },
          {
            transform: `translate(-50px, -110px) rotate(-25deg) ${turned}`,
            opacity: 1,
            offset: 0.55,
          },
          { transform: `translate(-120px, -240px) rotate(-60deg) ${turned}`, opacity: 0 },
        ],
        { duration: PACK_TIMELINE.strip, easing: PACK_EASE_STRIP, fill: 'both' },
      ),
    );
    setStage('torn');
  };

  const startOpen = (via: OpenVia): void => {
    if (stage !== 'sealed') return;
    viaRef.current = via;
    if (reducedMotion) {
      setStage('torn');
      return;
    }
    playPackSound('tear');
    finishTear();
  };

  const stopRunning = (): void => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    frameRef.current = null;
    timerRef.current = null;
  };

  useEffect(() => {
    openedAtRef.current = performance.now();
    return stopRunning;
  }, []);

  // Closing (收下 / Esc) stops the deal timer, so nothing lands while the dialog fades out.
  useEffect(() => {
    if (!open) stopRunning();
  }, [open]);

  const land = (): void => {
    stopRunning();
    for (const animation of animationsRef.current) animation.cancel();
    animationsRef.current = [];
    setStage('landed');
    onLanded();
  };

  /** 跳过: the cards land as soon as the draw is confirmed (at once when it already is). */
  const skip = (): void => {
    if (stage === 'landed') return;
    if (stage === 'dealing') {
      land();
      return;
    }
    if (stage === 'sealed') viaRef.current = 'skip';
    stopRunning();
    setSkipRequested(true);
    setStage('torn');
  };

  // Torn and confirmed: deal the cards (a skipped pack has landed already).
  useEffect(() => {
    if (held !== 'torn' || results === null || placement === null) return;
    const openedAt = openedAtRef.current;
    if (openedAt === null) throw new Error('[FAIL-FAST] The pack opened before it appeared');
    gachaLog.info('pack opened', {
      drawType: pool,
      count: results.length,
      via: viaRef.current,
      msToOpen: Math.round(performance.now() - openedAt),
    });
    if (skipRequested) {
      onLanded();
      return;
    }
    const pack = element(packRef, 'pack');
    const cards = element(cardsRef, 'cards');
    if (reducedMotion) {
      track(
        pack.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: PACK_TIMELINE.reducedPackFade,
          fill: 'forwards',
        }),
      );
      cardRefs.current.forEach((card) => {
        if (card === null) return;
        track(
          card.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: PACK_TIMELINE.reducedCardFade,
            delay: PACK_TIMELINE.reducedCardDelay,
            fill: 'both',
          }),
        );
      });
      timerRef.current = window.setTimeout(land, PACK_TIMELINE.reducedLand);
      return;
    }
    element(swayRef, 'sway').dataset['paused'] = 'true';
    const light = element(lightRef, 'light');
    track(
      light.animate(
        [
          { transform: 'scaleY(0)', opacity: 0 },
          { transform: 'scaleY(1)', opacity: 1, offset: 0.45 },
          { transform: 'scaleY(1.1)', opacity: 0 },
        ],
        { duration: PACK_TIMELINE.slitLight, easing: 'ease-out', fill: 'both' },
      ),
    );
    const packBox = pack.getBoundingClientRect();
    const cardsBox = cards.getBoundingClientRect();
    const packCentreY = packBox.top + packBox.height / 2 - cardsBox.top;
    const stackFromY = packCentreY + 20;
    const stackToY = packCentreY - packBox.height * 0.42;
    track(
      pack.animate(
        [
          { transform: 'none' },
          { transform: 'translateY(4%)', offset: 0.25 },
          { transform: `translateY(${window.innerHeight * 0.95}px) rotate(9deg)` },
        ],
        {
          duration: PACK_TIMELINE.packDrop,
          delay: PACK_TIMELINE.packDropAt,
          easing: PACK_EASE_DROP,
          fill: 'both',
        },
      ),
    );
    track(
      element(floorRef, 'floor').animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: PACK_TIMELINE.reducedPackFade,
        delay: PACK_TIMELINE.packDropAt,
        fill: 'both',
      }),
    );
    track(
      pack.animate([{ zIndex: 3 }, { zIndex: 1 }], {
        duration: 1,
        delay: PACK_TIMELINE.dealAt,
        fill: 'forwards',
      }),
    );
    placement.order.forEach((resultIndex, rank) => {
      const card = cardRefs.current[resultIndex];
      if (card === undefined || card === null)
        throw new Error(`[FAIL-FAST] Card ${resultIndex} is not mounted`);
      const jitter = (rank - 2) * 3;
      const dealtAt = PACK_TIMELINE.dealAt + rank * PACK_TIMELINE.dealGap;
      const stackTop = `translate(${jitter}px, ${stackToY}px) rotate(${jitter * 0.6}deg)`;
      const landedAt = slotTransform(placement, resultIndex, card.offsetWidth, card.offsetHeight);
      track(
        card.animate(
          [
            { transform: `translate(${jitter}px, ${stackFromY}px) rotate(${jitter}deg)` },
            { transform: stackTop },
          ],
          {
            duration: PACK_TIMELINE.rise,
            delay: PACK_TIMELINE.riseDelay,
            easing: PACK_EASE_OUT,
            fill: 'backwards',
          },
        ),
      );
      track(
        card.animate([{ transform: stackTop }, { transform: landedAt }], {
          duration: PACK_TIMELINE.deal,
          delay: dealtAt,
          easing: PACK_SPRING,
          fill: 'both',
        }),
      );
      track(
        card.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: 1,
          delay: PACK_TIMELINE.riseDelay,
          fill: 'both',
        }),
      );
      // In the stack the first dealt is on top and the highest at the bottom; each takes its
      // landed layer part way through its flight.
      const layer = layerOf(resultIndex);
      track(
        card.animate(
          [
            { zIndex: 50 - rank, offset: 0 },
            { zIndex: 50 - rank, offset: 0.45 },
            { zIndex: layer, offset: 0.45 },
            { zIndex: layer },
          ],
          { duration: PACK_TIMELINE.deal, delay: dealtAt, fill: 'both' },
        ),
      );
      const tilt = card.querySelector<HTMLElement>('.pack-card-tilt');
      if (tilt === null) throw new Error('[FAIL-FAST] Pack card has no tilt layer');
      track(
        tilt.animate(
          [
            { transform: 'rotateY(0deg) rotateX(0deg)' },
            { transform: `rotateY(${rank % 2 ? 22 : -22}deg) rotateX(10deg)`, offset: 0.35 },
            { transform: 'rotateY(0deg) rotateX(0deg)' },
          ],
          { duration: PACK_TIMELINE.deal, delay: dealtAt, easing: 'ease-out' },
        ),
      );
    });
    for (const animation of scatterAsh(element(rootRef, 'stage'), PACK_TIMELINE.ashAt))
      track(animation);
    timerRef.current = window.setTimeout(land, dealEndMs(results.length));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per opening, when the torn pack's draw is confirmed; the handlers it reads are this render's
  }, [held, results]);

  // Landed: the key comes in, the top card (legendary and above) shines once with a chime.
  useEffect(() => {
    if (stage !== 'landed' || placement === null || results === null) return;
    if (reducedMotion || reopened) return;
    track(
      element(keyRef, 'key').animate(
        [
          { opacity: 0, transform: 'translateY(8px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: PACK_TIMELINE.keyIn, easing: PACK_EASE_OUT },
      ),
    );
    const topItem = results[placement.top];
    if (topItem !== undefined && rarityRank(topItem.rarity) >= LEGENDARY_RANK) {
      playPackSound('chime');
      const glare = glareRefs.current[placement.top];
      if (glare === undefined || glare === null)
        throw new Error('[FAIL-FAST] Top card has no glare');
      glare.animate([{ opacity: 0.15 }, { opacity: 0.9 }, { opacity: 0.15 }], {
        duration: PACK_TIMELINE.glare,
        easing: 'ease-out',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- plays once when the cards land; results and placement are fixed by then
  }, [stage]);

  const tilt = useCardTilt(stage === 'landed');

  const onPackPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    // Only the primary button tears (drag guide: a secondary press opens the context menu).
    if (stage !== 'sealed' || event.button !== 0) return;
    const box = element(packRef, 'pack').getBoundingClientRect();
    dragRef.current = {
      inBand: event.clientY - box.top < box.height * TEAR_BAND,
      left: box.left,
      width: box.width,
      x0: event.clientX,
      y0: event.clientY,
      moved: false,
      sounded: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    element(swayRef, 'sway').dataset['paused'] = 'true';
  };
  const onPackPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (drag === null || stage !== 'sealed' || reducedMotion) return;
    // Any direction counts as moving (a vertical swipe is not a tap); only a sideways drag tears.
    if (Math.hypot(event.clientX - drag.x0, event.clientY - drag.y0) > DRAG_SLOP_PX) {
      drag.moved = true;
    }
    if (!drag.inBand || !drag.moved) return;
    if (!drag.sounded) {
      drag.sounded = true;
      playPackSound('tear');
    }
    advanceTear(Math.min(Math.max((event.clientX - drag.left) / drag.width, 0), 1));
    if (tearPeakRef.current >= 0.98) {
      dragRef.current = null;
      viaRef.current = 'tear';
      finishTear();
    }
  };
  const onPackPointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag === null || stage !== 'sealed') return;
    if (!drag.moved) {
      startOpen('tap');
      return;
    }
    // A swipe opens the pack only along the tear band, and only once torn far enough.
    if (drag.inBand && !reducedMotion && tearPeakRef.current >= TEAR_FINISH_AT) {
      viaRef.current = 'tear';
      finishTear();
      return;
    }
    element(swayRef, 'sway').dataset['paused'] = 'false';
  };
  const onPackKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    startOpen('key');
  };
  /** A drag the browser took away (pointercancel, or capture lost without a pointerup). */
  const onPackPointerCancel = () => {
    if (dragRef.current === null) return;
    dragRef.current = null;
    if (stage === 'sealed') element(swayRef, 'sway').dataset['paused'] = 'false';
  };

  const landed = stage === 'landed';
  const announcement = landed && results !== null ? `开包完成，${results.length} 张卡已展开` : '';
  const golden = look.pool === 'golden';
  const variant = golden ? '黄金' : '月夜';
  const packName = golden ? '黄金卡包' : '卡包';
  const moon = golden ? 'gold-moon' : `${look.palette}-moon`;

  return (
    <AppDialog.Root
      open={open}
      onOpenChange={(details) => {
        // Before the draw is confirmed there is nothing to keep: the pack stays until it is.
        if (!details.open && results !== null) onClose();
      }}
      onExitComplete={onExitComplete}
      closeOnInteractOutside={false}
      lazyMount
      unmountOnExit
    >
      <AppDialog.Portal>
        <AppDialog.Positioner placement="fill">
          <AppDialog.Content
            className="pack-reveal"
            data-testid={TESTIDS.gachaPackReveal}
            data-stage={stage}
          >
            <div ref={rootRef} className="pack-stage">
              <AppDialog.Title className="pack-sr">{packName}</AppDialog.Title>
              {!landed && (
                <div
                  ref={packRef}
                  className="pack"
                  data-pool={look.pool}
                  data-palette={look.palette}
                  style={{
                    '--pack-skin': `var(--gacha-pack-${look.palette}-skin)`,
                    '--pack-deep': `var(--gacha-pack-${look.palette}-deep)`,
                    '--pack-accent': golden
                      ? 'var(--gacha-pack-gold-text)'
                      : `var(--gacha-pack-${look.palette}-accent)`,
                    '--pack-moon-1': `var(--gacha-pack-${moon}-1)`,
                    '--pack-moon-2': `var(--gacha-pack-${moon}-2)`,
                    '--pack-moon-3': `var(--gacha-pack-${moon}-3)`,
                    '--pack-wordmark-chars': String([...look.gameName].length),
                  }}
                >
                  <div ref={lightRef} className="pack-light" aria-hidden />
                  <div ref={swayRef} className="pack-sway" data-paused="false">
                    <div ref={bagRef} className="pack-bag">
                      <PackSkin />
                    </div>
                    <svg ref={tearSvgRef} className="pack-tear" aria-hidden data-torn="false">
                      <defs>
                        <linearGradient id={`${gradientId}-slit`} x1="0" y1="1" x2="0" y2="0">
                          <stop offset="0" className="pack-slit-stop-1" />
                          <stop offset=".45" className="pack-slit-stop-2" />
                          <stop offset="1" className="pack-slit-stop-3" />
                        </linearGradient>
                        <radialGradient id={`${gradientId}-leak`} cx=".5" cy="1" r=".75">
                          <stop
                            ref={leakStopRef}
                            offset="0"
                            className="pack-leak-stop"
                            stopOpacity="0"
                          />
                          <stop offset="1" className="pack-leak-stop" stopOpacity="0" />
                        </radialGradient>
                        <filter
                          id={`${gradientId}-soft`}
                          x="-30%"
                          y="-80%"
                          width="160%"
                          height="260%"
                        >
                          <feGaussianBlur stdDeviation="5" />
                        </filter>
                      </defs>
                      <ellipse
                        ref={leakRef}
                        fill={`url(#${gradientId}-leak)`}
                        filter={`url(#${gradientId}-soft)`}
                      />
                      <polygon ref={slitRef} fill={`url(#${gradientId}-slit)`} />
                      <polyline ref={slitBackRef} className="pack-slit-back" />
                      <polyline ref={slitFrontRef} className="pack-slit-front" />
                    </svg>
                    <div ref={stripRef} className="pack-strip" aria-hidden data-torn="false">
                      <PackSkin strip />
                      <svg className="pack-strip-edge">
                        <polyline ref={stripEdgeRef} />
                      </svg>
                    </div>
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
                      <span>{packName}</span>
                      <span>{count} 张</span>
                    </div>
                  </div>
                  <div ref={floorRef} className="pack-floor" aria-hidden />
                  <button
                    type="button"
                    className="pack-hit"
                    aria-label={packLabel(look.pool, count)}
                    disabled={stage !== 'sealed'}
                    onPointerDown={onPackPointerDown}
                    onPointerMove={onPackPointerMove}
                    onPointerUp={onPackPointerUp}
                    onPointerCancel={onPackPointerCancel}
                    onLostPointerCapture={onPackPointerCancel}
                    onKeyDown={onPackKeyDown}
                  />
                </div>
              )}
              <div
                ref={cardsRef}
                className="pack-cards"
                style={{ '--pack-card-scale': String(placement?.scale ?? 1) }}
              >
                {results !== null &&
                  placement !== null &&
                  results.map((item, index) => {
                    const slot = placement.slots[index];
                    if (slot === undefined)
                      throw new Error(`[FAIL-FAST] Card ${index} has no slot`);
                    const name = nameOf(item);
                    return (
                      <div
                        key={`${item.rewardType}:${item.rewardId}:${index}`}
                        ref={(node) => {
                          cardRefs.current[index] = node;
                        }}
                        className="pack-card"
                        data-rarity={item.rarity}
                        data-color={cardColorOf(item.rarity, item.rewardId) ?? undefined}
                        data-landed={landed}
                        data-dragging="false"
                        data-side={slotSide(slot.x)}
                        role="img"
                        aria-label={cardLabel(item, name)}
                        style={{
                          '--slot-x': String(slot.x),
                          '--slot-y': String(slot.y),
                          '--slot-rot': String(slot.rot),
                          '--card-layer': String(layerOf(index)),
                          '--card-index': String(index),
                        }}
                        onPointerDown={tilt.onPointerDown}
                        onPointerMove={tilt.onPointerMove}
                        onPointerUp={tilt.onPointerUp}
                        onPointerCancel={tilt.onPointerCancel}
                        onLostPointerCapture={tilt.onPointerCancel}
                      >
                        <div className="pack-card-bob">
                          <div className="pack-card-tilt">
                            <div className="pack-card-slab" />
                            <div className="pack-card-face">
                              {item.rarity === 'mythic' && <div className="pack-card-plate" />}
                              <div className="pack-card-window" />
                              <div className="pack-card-row">
                                <span className="pack-card-name">{name}</span>
                                <span className="pack-card-kind">
                                  {REWARD_TYPE_LABELS[item.rewardType]}
                                </span>
                              </div>
                              <div className="pack-card-rule" />
                              <div className="pack-card-meta">
                                {item.isDuplicate ? (
                                  <span>◆ +{item.shardsAwarded}</span>
                                ) : (
                                  <span className="pack-card-new">NEW</span>
                                )}
                                <span>{rarityStarLabel(item.rarity)}</span>
                              </div>
                            </div>
                            <div className="pack-card-pop" data-art={item.rewardType}>
                              <PackCardArt
                                rewardType={item.rewardType}
                                rewardId={item.rewardId}
                                productUi={productUi}
                              />
                            </div>
                            {item.isPityTriggered && <span className="pack-card-pity">保底</span>}
                            <div className="pack-card-gloss" />
                            <div className="pack-card-foil" />
                            <div className="pack-card-glitter" />
                            <div
                              ref={(node) => {
                                glareRefs.current[index] = node;
                              }}
                              className="pack-card-glare"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
              <div ref={keyRef} className="pack-key">
                {/* Distinct keys: a held Enter on 跳过 cannot carry over to 收下 and close the pack. */}
                {/* The opener is gone once the cards land: 收下 takes focus as it mounts. */}
                {landed ? (
                  <Button key="take" autoFocus size="lg" onClick={onClose}>
                    收下
                  </Button>
                ) : (
                  <Button key="skip" size="lg" variant="secondary" onClick={skip}>
                    跳过
                  </Button>
                )}
              </div>
              <p className="pack-sr" aria-live="polite">
                {announcement}
              </p>
            </div>
          </AppDialog.Content>
        </AppDialog.Positioner>
      </AppDialog.Portal>
    </AppDialog.Root>
  );
}

/** The bag's printed skin: the bag and its torn strip wear the same one. */
function PackSkin({ strip = false }: { readonly strip?: boolean }) {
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
