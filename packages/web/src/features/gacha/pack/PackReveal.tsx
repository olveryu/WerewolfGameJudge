/**
 * One card pack's opening (docs/gacha-system-design.md §7, approved prototype v4): the pack
 * appears the moment it is asked for, is torn open by a drag along its crimped top (or a tap /
 * Enter / Space, which plays the same tear), and deals its five cards into a 2-2-1 spread that is
 * the result page itself. Cards tilt under the finger once landed. Everything is DOM with CSS 3D
 * and Web Animations, moving only transform and opacity; the stage never depends on WebGL.
 *
 * The pack is confirmed before any card shows: a pack torn before the server answers waits open.
 * Nothing skips the opening. In a chain of packs the dialog stays up and each pack is a fresh
 * stage; the keys appear only once the cards have landed. Reduced motion keeps the tap but fades
 * instead of flying. Animations are never caught: a failure reaches the error boundary.
 */
import './PackReveal.css';

import { PACK_FLOOR, PACK_SIZE, type PackType } from '@game-judge/game-engine/product/rewards';
import type { MouseEvent, PointerEvent, RefObject } from 'react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import gem from '@/assets/journal/gem.svg';
import sky from '@/assets/journal/sky.webp';
import { AppDialog } from '@/components/AppDialog';
import { Button } from '@/components/Button';
import { InkWash } from '@/components/InkWash';
import { PlacedHeading } from '@/components/SectionHeading';
import { RARITY_VISUAL } from '@/config/rarityVisual';
import { applyPackPalette } from '@/features/gacha/gachaPalette';
import type { GachaCard, GachaOpenResponse } from '@/features/gacha/services/gachaApi';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import { getRewardDisplayName } from '@/features/product/model/rewardDisplayName';
import { usePrefersReducedMotion } from '@/scene/usePrefersReducedMotion';
import { TESTIDS } from '@/testids';
import { readWindowSize } from '@/theme/windowClass';
import { gachaLog } from '@/utils/logger';

import { dropShreds, scatterAsh } from './packAsh';
import { packName, PackPrint, PackSkin } from './PackBag';
import { cardLabel, PackCardFace } from './PackCard';
import { dealEndMs, PACK_TIMELINE, placeCards, rarityRank } from './packChoreography';
import { PACK_EASE_DROP, PACK_EASE_OUT, PACK_EASE_STRIP, PACK_SPRING } from './packEasing';
import type { PackLook } from './packLook';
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

type OpenVia = 'tear' | 'tap' | 'key';
/** What the player has done to the pack; dealing and landing also wait on the server. */
type HeldStage = 'sealed' | 'tearing' | 'torn' | 'landed';
type Stage = HeldStage | 'dealing';

/**
 * Most packs a run shows as dots: a dot is `--space-large` (24px) wide with a `--space-tight`
 * (4px) gap, and a 390px phone leaves 350px between the `--space-screen-h` margins, so 12 fit
 * on one line. A longer run shows only its 第 i / n 包 line.
 */
const CHAIN_DOTS_MAX = 12;

/** Where this pack sits in the run of packs being opened (0-based `index` of `size`). */
export interface PackChainPosition {
  readonly index: number;
  readonly size: number;
}

interface PackRevealProps {
  readonly open: boolean;
  readonly onExitComplete: () => void;
  /** The bag's look, fixed when the pack appears (the stack's top pack, or its place in the run). */
  readonly look: PackLook;
  readonly chain: PackChainPosition;
  /** The opened pack; null while its request is in flight. */
  readonly pack: GachaOpenResponse | null;
  /** The pack shown again after 收下 (查看刚才的卡包): the cards are landed from the start. */
  readonly reopened: boolean;
  readonly productUi: ClientProductUi;
  /** The cards have landed (the result page is showing). */
  readonly onLanded: () => void;
  /** 下一包: open the chain's next pack. Offered only while packs remain in the chain. */
  readonly onNext: () => void;
  /** 收下 / 先收下 / 查看汇总, or a close once the pack is confirmed: this run of packs ends. */
  readonly onTake: () => void;
}

/** The pack's spoken name: five cards, at least one at the pack's floor. */
function packLabel(packType: PackType): string {
  const name = packType === 'golden' ? '打开黄金卡包' : '打开卡包';
  return `${name}：${PACK_SIZE} 张，至少 1 张${RARITY_VISUAL[PACK_FLOOR[packType]].label}以上`;
}

function element<T extends Element>(ref: { readonly current: T | null }, what: string): T {
  if (ref.current === null) throw new Error(`[FAIL-FAST] Pack ${what} is not mounted`);
  return ref.current;
}

/**
 * The opening's dialog: it stays up through a whole chain of packs, each pack a fresh stage
 * (keyed by its place in the chain, so each one tears and deals anew in the look the run gave it).
 */
export function PackReveal(props: PackRevealProps) {
  const { open, onExitComplete, pack, onTake } = props;
  const firstKeyRef = useRef<HTMLButtonElement>(null);
  return (
    <AppDialog.Root
      open={open}
      logName="PackReveal"
      initialFocusEl={props.reopened ? () => firstKeyRef.current : undefined}
      onOpenChange={(details) => {
        // Before the pack is confirmed there is nothing to keep: the pack stays until it is.
        if (!details.open && pack !== null) onTake();
      }}
      onExitComplete={onExitComplete}
      closeOnInteractOutside={false}
      lazyMount
      unmountOnExit
    >
      <AppDialog.Portal>
        <AppDialog.Positioner placement="fill">
          {/* The dialog's surface stays mounted for the whole chain: the dialog layer tracks this
              one node (remounting it leaves the new surface behind the modal's pointer block). */}
          <AppDialog.Content className="pack-reveal">
            <PackStage key={props.chain.index} firstKeyRef={firstKeyRef} {...props} />
          </AppDialog.Content>
        </AppDialog.Positioner>
      </AppDialog.Portal>
    </AppDialog.Root>
  );
}

function PackStage({
  firstKeyRef,
  open,
  look,
  chain,
  pack,
  reopened,
  productUi,
  onLanded,
  onNext,
  onTake,
}: PackRevealProps & { readonly firstKeyRef: RefObject<HTMLButtonElement | null> }) {
  const gradientId = useId();
  const reducedMotion = usePrefersReducedMotion();
  const results = pack?.cards ?? null;
  const { packType } = look;
  const [held, setStage] = useState<HeldStage>(() =>
    reopened && results !== null ? 'landed' : 'sealed',
  );
  // A torn pack deals once the server has confirmed it.
  const stage: Stage = held === 'torn' && results !== null ? 'dealing' : held;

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
  const keyRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const glareRefs = useRef<(HTMLDivElement | null)[]>([]);

  const geometryRef = useRef<PackGeometry | null>(null);
  const tearPeakRef = useRef(0);
  const suppressPointerClickRef = useRef(false);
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
  const nameOf = (item: GachaCard): string =>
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

  const drawTear = useCallback((p: number): void => {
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
  }, []);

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

  const landed = stage === 'landed';
  useLayoutEffect(() => {
    const stageRoot = element(rootRef, 'stage');
    applyPackPalette(stageRoot);
  }, []);

  useLayoutEffect(() => {
    if (landed) return;
    const pack = element(packRef, 'pack');
    const measure = () => {
      const { offsetWidth, offsetHeight } = pack;
      const previous = geometryRef.current;
      if (previous?.width === offsetWidth && previous.height === offsetHeight) return;
      geometryRef.current = packGeometry(offsetWidth, offsetHeight);
      drawTear(tearPeakRef.current);
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(pack);
    return () => resize.disconnect();
  }, [drawTear, landed]);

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

  // Torn and confirmed: deal the cards.
  useEffect(() => {
    if (held !== 'torn' || pack === null || placement === null) return;
    const openedAt = openedAtRef.current;
    if (openedAt === null) throw new Error('[FAIL-FAST] The pack opened before it appeared');
    gachaLog.info('pack opened', {
      packType,
      packId: pack.packId,
      chainIndex: chain.index,
      chainSize: chain.size,
      via: viaRef.current,
      msToOpen: Math.round(performance.now() - openedAt),
    });
    const packElement = element(packRef, 'pack');
    if (reducedMotion) {
      track(
        packElement.animate([{ opacity: 1 }, { opacity: 0 }], {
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
    const packBox = packElement.getBoundingClientRect();
    // The grid owns the landing positions. Move each card back to the bag, then deal to rest.
    const flights = placement.order.map((resultIndex) => {
      const card = cardRefs.current[resultIndex];
      if (!card) throw new Error(`[FAIL-FAST] Card ${resultIndex} is not mounted`);
      const box = card.getBoundingClientRect();
      return {
        resultIndex,
        card,
        x: packBox.left + packBox.width / 2 - box.left - box.width / 2,
        y: packBox.top + packBox.height / 2 - box.top - box.height / 2,
        rest: getComputedStyle(card).transform,
      };
    });
    track(
      packElement.animate(
        [
          { transform: 'none' },
          { transform: 'translateY(4%)', offset: 0.25 },
          { transform: `translateY(${readWindowSize().height * 0.95}px) rotate(9deg)` },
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
      packElement.animate([{ zIndex: 3 }, { zIndex: 1 }], {
        duration: 1,
        delay: PACK_TIMELINE.dealAt,
        fill: 'forwards',
      }),
    );
    flights.forEach(({ card, resultIndex, x, y, rest }, rank) => {
      const jitter = (rank - 2) * 3;
      const dealtAt = PACK_TIMELINE.dealAt + rank * PACK_TIMELINE.dealGap;
      const stackTop = `translate(${x + jitter}px, ${y - packBox.height * 0.42}px) rotate(${jitter * 0.6}deg)`;
      track(
        card.animate(
          [
            { transform: `translate(${x + jitter}px, ${y + 20}px) rotate(${jitter}deg)` },
            { transform: stackTop },
          ],
          {
            duration: PACK_TIMELINE.rise,
            delay: PACK_TIMELINE.riseDelay,
            easing: PACK_EASE_OUT,
            fill: 'both',
          },
        ),
      );
      track(
        card.animate([{ transform: stackTop }, { transform: rest }], {
          duration: PACK_TIMELINE.deal,
          delay: dealtAt,
          easing: PACK_SPRING,
          fill: 'forwards',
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
    timerRef.current = window.setTimeout(land, dealEndMs(pack.cards.length));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per opening, when the torn pack is confirmed; the handlers it reads are this render's
  }, [held, pack]);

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
    suppressPointerClickRef.current = false;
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
      element(swayRef, 'sway').dataset['paused'] = 'false';
      return;
    }
    suppressPointerClickRef.current = true;
    // A swipe opens the pack only along the tear band, and only once torn far enough.
    if (drag.inBand && !reducedMotion && tearPeakRef.current >= TEAR_FINISH_AT) {
      viaRef.current = 'tear';
      finishTear();
      return;
    }
    element(swayRef, 'sway').dataset['paused'] = 'false';
  };
  const onPackClick = (event: MouseEvent<HTMLButtonElement>) => {
    const followedPointerDrag = event.detail > 0 && suppressPointerClickRef.current;
    suppressPointerClickRef.current = false;
    if (followedPointerDrag) return;
    // detail 0 = activation without a pointer press (Enter/Space, assistive tech).
    startOpen(event.detail === 0 ? 'key' : 'tap');
  };
  /** A drag the browser took away (pointercancel, or capture lost without a pointerup). */
  const onPackPointerCancel = () => {
    if (dragRef.current === null) return;
    dragRef.current = null;
    if (stage === 'sealed') element(swayRef, 'sway').dataset['paused'] = 'false';
  };

  useLayoutEffect(() => {
    if (landed) element(firstKeyRef, 'primary action').focus({ preventScroll: true });
  }, [firstKeyRef, landed]);
  const announcement = landed && results !== null ? `开包完成，${results.length} 张卡已展开` : '';
  const remaining = chain.size - chain.index - 1;

  return (
    <div
      ref={rootRef}
      className="pack-stage"
      data-testid={TESTIDS.gachaPackReveal}
      data-stage={stage}
      data-chain={chain.size > 1}
    >
      <AppDialog.Title className="pack-sr">{packName(look)}</AppDialog.Title>
      <InkWash className="pack-scenery" src={sky} />
      {chain.size > 1 && (
        <div className="pack-chain">
          {chain.size <= CHAIN_DOTS_MAX && (
            <div className="pack-chain-dots" aria-hidden>
              {Array.from({ length: chain.size }, (_, index) => (
                <span
                  key={index}
                  className="pack-chain-dot"
                  data-state={
                    index < chain.index ? 'done' : index === chain.index ? 'current' : 'ahead'
                  }
                />
              ))}
            </div>
          )}
          <p className="pack-chain-label">
            第 {chain.index + 1} / {chain.size} 包
          </p>
        </div>
      )}
      {!landed && (
        <div ref={packRef} className="pack" data-pack-type={look.packType}>
          <div ref={lightRef} className="pack-light" aria-hidden />
          <div ref={swayRef} className="pack-sway" data-paused="false">
            <div ref={bagRef} className="pack-bag">
              <PackSkin type={look.packType} />
            </div>
            <svg ref={tearSvgRef} className="pack-tear" aria-hidden data-torn="false">
              <defs>
                <linearGradient id={`${gradientId}-slit`} x1="0" y1="1" x2="0" y2="0">
                  <stop offset="0" className="pack-slit-stop-1" />
                  <stop offset=".45" className="pack-slit-stop-2" />
                  <stop offset="1" className="pack-slit-stop-3" />
                </linearGradient>
                <radialGradient id={`${gradientId}-leak`} cx=".5" cy="1" r=".75">
                  <stop ref={leakStopRef} offset="0" className="pack-leak-stop" stopOpacity="0" />
                  <stop offset="1" className="pack-leak-stop" stopOpacity="0" />
                </radialGradient>
                <filter id={`${gradientId}-soft`} x="-30%" y="-80%" width="160%" height="260%">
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
              <PackSkin type={look.packType} strip />
              <svg className="pack-strip-edge">
                <polyline ref={stripEdgeRef} />
              </svg>
            </div>
            <PackPrint look={look} />
          </div>
          <div ref={floorRef} className="pack-floor" aria-hidden />
          <button
            type="button"
            className="pack-hit"
            aria-label={packLabel(look.packType)}
            disabled={stage !== 'sealed'}
            onPointerDown={onPackPointerDown}
            onPointerMove={onPackPointerMove}
            onPointerUp={onPackPointerUp}
            onPointerCancel={onPackPointerCancel}
            onLostPointerCapture={onPackPointerCancel}
            onClick={onPackClick}
          />
        </div>
      )}
      <div
        role="group"
        className="pack-spread"
        data-testid={TESTIDS.gachaResults}
        aria-label="本包奖励"
        inert={!landed}
        tabIndex={landed ? 0 : undefined}
      >
        {(stage === 'dealing' || landed) && chain.size === 1 && (
          <div className="pack-result-heading">
            <PlacedHeading className="pack-result-title">本次获得</PlacedHeading>
            <p className="pack-result-sub">
              {look.packType === 'golden' ? '黄金卡包' : '普通卡包'} · 1 包 / {PACK_SIZE} 张
            </p>
          </div>
        )}
        <div className="pack-cards">
          {results !== null &&
            placement !== null &&
            results.map((item, index) => {
              const slot = placement.slots[index];
              if (slot === undefined) throw new Error(`[FAIL-FAST] Card ${index} has no slot`);
              const name = nameOf(item);
              return (
                <div
                  key={`${item.rewardType}:${item.rewardId}:${index}`}
                  ref={(node) => {
                    cardRefs.current[index] = node;
                  }}
                  className="pack-card"
                  data-rarity={item.rarity}
                  data-landed={landed}
                  data-dragging="false"
                  data-side={slot.side}
                  role="img"
                  aria-label={cardLabel(item, name)}
                  style={{
                    '--slot-row': String(slot.row),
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
                  <PackCardFace
                    item={item}
                    name={name}
                    productUi={productUi}
                    glareRef={(node) => {
                      glareRefs.current[index] = node;
                    }}
                  />
                </div>
              );
            })}
        </div>
        {(stage === 'dealing' || landed) && pack !== null && (
          <p className="pack-totals">
            <span>
              新获得 <strong>{pack.cards.filter((card) => card.isNew).length}</strong> 件
            </span>
            <span>
              <InkWash src={gem} />
              碎片合计 <strong>+{pack.totalShardsAwarded}</strong>
            </span>
          </p>
        )}
      </div>
      <div
        ref={keyRef}
        className="pack-key"
        data-testid={TESTIDS.gachaActions}
        inert={!landed}
        aria-hidden={!landed}
      >
        {/* Lay out the real keys before measuring the flight, but expose them only on landing. */}
        {(stage === 'dealing' || landed) &&
          (reopened || chain.size === 1 ? (
            <Button
              ref={firstKeyRef}
              variant="stage-primary"
              data-brush="fill"
              size="lg"
              fullWidth
              onClick={onTake}
            >
              收下
            </Button>
          ) : remaining > 0 ? (
            <>
              <Button
                ref={firstKeyRef}
                variant="stage-primary"
                data-brush="fill"
                size="lg"
                fullWidth
                onClick={onNext}
              >
                下一包 · 剩 {remaining}
              </Button>
              <Button size="lg" fullWidth variant="stage-secondary" data-brush onClick={onTake}>
                先收下，剩下的以后开
              </Button>
            </>
          ) : (
            <Button
              ref={firstKeyRef}
              variant="stage-primary"
              data-brush="fill"
              size="lg"
              fullWidth
              onClick={onTake}
            >
              查看汇总
            </Button>
          ))}
      </div>
      <p className="pack-sr" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}
