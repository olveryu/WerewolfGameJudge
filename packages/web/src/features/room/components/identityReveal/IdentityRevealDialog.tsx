/**
 * The one identity reveal: every game's own view of its identity, first and on review.
 *
 * `first` plays the fixed ~5 s sequence (ink blooms on paper, ink closes in, the card is dealt and
 * flipped, the details slide in) and cannot be skipped: no Escape, no outside press, and 「知道了」
 * stays `aria-disabled` until its own entrance keyframe ends. `review` fades the same dwell frame
 * in and the key works at once. Every role and game shares one palette and one timeline
 * (`theme/motion.ts` IDENTITY_REVEAL_TIMELINE, `theme/colors.ts` revealColors): the faction is
 * written, never coloured. The exit is the shared dialog exit (`motion="pop-exit"`).
 *
 * Motion is CSS alone (IdentityRevealDialog.css); the script writes only custom properties and
 * reads `animationend` to unlock the key, never a timer.
 */
import './IdentityRevealDialog.css';

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { type AnimationEvent, type RefObject, useEffect, useId, useRef, useState } from 'react';

import { AppDialog } from '@/components/AppDialog';
import { Button } from '@/components/Button';
import { RolePortrait, type RolePortraitImage } from '@/components/RolePortrait';
import { TESTIDS } from '@/testids';
import { assetLog, log } from '@/utils/logger';

import type { DescriptionField } from '../../model/RevealRoleData';
import { IdentitySkillBox } from './IdentitySkillBox';
import type { RevealArt, RevealAssetImage } from './revealAssets';

const revealLog = log.extend('IdentityReveal');

/** How the reveal opens: frozen when it opens (`first` until the view is on record). */
export type RevealEntrance = 'first' | 'review';

/** The role card's one left-column row: its faction, or the round's word where that is the news. */
export interface RevealDetail {
  readonly label: string;
  readonly value: string;
  /** The e2e handle on the value, where a game's page object reads it (the fibking word). */
  readonly valueTestId: string | null;
}

/**
 * The card face and left column: a role card, or the undercover word card (a civilian and the
 * undercover see the same card; the blank knows it is blank). `takeover` is the undercover card's
 * one extra row, shown while the viewer drives a bot's seat.
 */
export type RevealFace =
  | {
      readonly kind: 'role';
      readonly portrait: RolePortraitImage;
      /** The left column's rows beside the card, as the game declares them (none, or a faction). */
      readonly details: readonly RevealDetail[];
    }
  | { readonly kind: 'undercoverWord'; readonly word: string; readonly takeover: boolean }
  | { readonly kind: 'undercoverBlank'; readonly takeover: boolean };

/**
 * The identity as the reveal draws it: the shown name and its sections, nothing else. No id
 * reaches the reveal (a disguise's id is its real identity) and no faction (anti-peek); the logs
 * name the shown art by its asset id.
 */
export interface IdentityRevealRole {
  readonly name: string;
  readonly description: readonly DescriptionField[];
}

export interface IdentityRevealDialogProps {
  readonly open: boolean;
  readonly entrance: RevealEntrance;
  readonly role: IdentityRevealRole;
  readonly art: RevealArt;
  readonly face: RevealFace;
  /** Log context, the same as RolePortraitImage's. */
  readonly gameType: GameType;
  /** The effective seat (0-based): log context and the undercover takeover row. */
  readonly seat: number;
  /** The view is being recorded: the card stays and the key shows it is busy. */
  readonly acknowledgeBlocked: boolean;
  readonly onAcknowledge: () => void;
  readonly onExitComplete: () => void;
  /** The e2e handles each game already uses: the dialog surface and the name plate. */
  readonly testIds: { readonly dialog: string; readonly name: string };
}

/** The blank's word: it has none, and knows it. */
const BLANK_WORD = '你是白板';

/** A word longer than this takes the smaller size in the 142px left column. */
const LONG_WORD_LENGTH = 3;

interface FaceText {
  /** The name plate on the card, the dialog's name. */
  readonly plate: string;
  /** The ink title over the bloom. */
  readonly title: string;
  /** The no-art glyph on an undercover card. */
  readonly glyph: string | null;
  readonly rows: readonly InfoRow[];
}

interface InfoRow {
  readonly label: string;
  readonly value: string;
  readonly emphasis: 'plain' | 'word' | 'long-word';
  readonly testId: string | null;
}

function wordEmphasis(word: string): InfoRow['emphasis'] {
  return [...word].length > LONG_WORD_LENGTH ? 'long-word' : 'word';
}

function takeoverRow(takeover: boolean, seat: number): readonly InfoRow[] {
  return takeover
    ? [
        {
          label: '接管提示',
          value: `正在接管 ${seat + 1} 号 · 机器人`,
          emphasis: 'plain',
          testId: null,
        },
      ]
    : [];
}

function toFaceText(face: RevealFace, role: IdentityRevealRole, seat: number): FaceText {
  switch (face.kind) {
    case 'role':
      return {
        plate: role.name,
        title: role.name,
        glyph: null,
        rows: face.details.map((detail) => ({
          label: detail.label,
          value: detail.value,
          emphasis: 'plain',
          testId: detail.valueTestId,
        })),
      };
    case 'undercoverWord':
      return {
        plate: face.word,
        title: '你的词',
        glyph: '?',
        rows: [
          { label: '身份', value: '?', emphasis: 'plain', testId: null },
          { label: '你的词', value: face.word, emphasis: wordEmphasis(face.word), testId: null },
          ...takeoverRow(face.takeover, seat),
        ],
      };
    case 'undercoverBlank':
      return {
        plate: BLANK_WORD,
        title: '你的词',
        glyph: '白',
        rows: [
          { label: '身份', value: '白板', emphasis: 'plain', testId: null },
          { label: '你的词', value: BLANK_WORD, emphasis: 'long-word', testId: null },
          ...takeoverRow(face.takeover, seat),
        ],
      };
    default: {
      const unreachable: never = face;
      throw new Error(`[FAIL-FAST] Unknown reveal face ${JSON.stringify(unreachable)}`);
    }
  }
}

/**
 * The ink's drawing space (the 390×780 design, sliced to cover any screen): where the ink blooms
 * and closes, the reach of the bloom and of the closing hole, and the line art's box.
 */
const INK_VIEW = { width: 390, height: 780 } as const;
const INK_FOCUS = { x: 195, y: 360 } as const;
const INK_BLOOM_RADIUS = 560;
const INK_HOLE_RADIUS = 500;
const INK_LINEART = { x: -25, y: 0, width: 440, height: 782 } as const;

/** The card face's size in the corner ornament's coordinates (the approved v6 card, 208×312). */
const CARD_VIEW = { width: 208, height: 312 } as const;
/** Where each corner ornament sits: the one drawn ornament, mirrored into the four corners. */
const CARD_CORNER_TRANSFORMS = [
  'translate(0 0)',
  `translate(${CARD_VIEW.width} 0) scale(-1 1)`,
  `translate(0 ${CARD_VIEW.height}) scale(1 -1)`,
  `translate(${CARD_VIEW.width} ${CARD_VIEW.height}) scale(-1 -1)`,
] as const;

/** The card frame's four corner ornaments (the approved v6 design), ids per instance. */
function IdentityRevealCorners() {
  const corner = `${useId()}-corner`;
  return (
    <svg
      className="identity-reveal-corners"
      viewBox={`0 0 ${CARD_VIEW.width} ${CARD_VIEW.height}`}
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <symbol id={corner} viewBox="0 0 40 40">
          <path d="M2 38 V10 Q2 2 10 2 H38" fill="none" stroke="currentColor" strokeWidth={2} />
          <path
            d="M8 30 V14 Q8 8 14 8 H30"
            fill="none"
            stroke="currentColor"
            strokeWidth={1}
            opacity={0.6}
          />
          <path
            d="M2 2 l6 0 l0 6 l-6 0 z"
            fill="currentColor"
            transform="translate(1 1) rotate(45 4 4)"
          />
          <circle cx={16} cy={16} r={2} fill="currentColor" />
        </symbol>
      </defs>
      {CARD_CORNER_TRANSFORMS.map((transform) => (
        <use
          key={transform}
          href={`#${corner}`}
          x={2}
          y={2}
          width={40}
          height={40}
          transform={transform}
        />
      ))}
    </svg>
  );
}

/**
 * The ink layer: the line art blooming through a frayed circle, then the ink closing in through a
 * frayed hole. The fraying is an SVG turbulence displacement (the approved v6 design); the motion
 * is CSS on the two circles and the drift group (IdentityRevealDialog.css). Ids are per instance.
 */
function IdentityRevealInk({ lineartUrl }: { readonly lineartUrl: string }) {
  const id = useId();
  const edge = `${id}-edge`;
  const edgeHard = `${id}-edge-hard`;
  const bloom = `${id}-bloom`;
  const lineart = `${id}-lineart`;
  const flood = `${id}-flood`;
  return (
    <svg
      className="identity-reveal-ink-art"
      viewBox={`0 0 ${INK_VIEW.width} ${INK_VIEW.height}`}
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <filter id={edge} x="-30%" y="-30%" width="160%" height="160%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.018"
            numOctaves={4}
            seed={7}
            result="noise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale={70}
            xChannelSelector="R"
            yChannelSelector="G"
            result="frayed"
          />
          <feGaussianBlur in="frayed" stdDeviation={6} />
        </filter>
        <filter id={edgeHard} x="-30%" y="-30%" width="160%" height="160%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.025"
            numOctaves={4}
            seed={3}
            result="noise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale={60}
            xChannelSelector="R"
            yChannelSelector="G"
            result="frayed"
          />
          <feGaussianBlur in="frayed" stdDeviation={2} />
        </filter>
        {/* Luminance masks: white keeps, black cuts. */}
        <mask
          id={bloom}
          maskUnits="userSpaceOnUse"
          x={0}
          y={0}
          width={INK_VIEW.width}
          height={INK_VIEW.height}
        >
          <rect width={INK_VIEW.width} height={INK_VIEW.height} fill="black" />
          <circle
            className="identity-reveal-bloom-dot"
            cx={INK_FOCUS.x}
            cy={INK_FOCUS.y}
            r={INK_BLOOM_RADIUS}
            fill="white"
            filter={`url(#${edge})`}
          />
        </mask>
        {/* The line art file's alpha is where its ink lies. */}
        <mask
          id={lineart}
          className="identity-reveal-lineart-mask"
          maskUnits="userSpaceOnUse"
          x={INK_LINEART.x}
          y={INK_LINEART.y}
          width={INK_LINEART.width}
          height={INK_LINEART.height}
        >
          <image
            href={lineartUrl}
            x={INK_LINEART.x}
            y={INK_LINEART.y}
            width={INK_LINEART.width}
            height={INK_LINEART.height}
            preserveAspectRatio="xMidYMid slice"
          />
        </mask>
        <mask
          id={flood}
          maskUnits="userSpaceOnUse"
          x={0}
          y={0}
          width={INK_VIEW.width}
          height={INK_VIEW.height}
        >
          <rect width={INK_VIEW.width} height={INK_VIEW.height} fill="white" />
          <circle
            className="identity-reveal-flood-hole"
            cx={INK_FOCUS.x}
            cy={INK_FOCUS.y}
            r={INK_HOLE_RADIUS}
            fill="black"
            filter={`url(#${edgeHard})`}
          />
        </mask>
      </defs>
      <g mask={`url(#${bloom})`}>
        <g className="identity-reveal-drift">
          <rect
            className="identity-reveal-lineart"
            x={INK_LINEART.x}
            y={INK_LINEART.y}
            width={INK_LINEART.width}
            height={INK_LINEART.height}
            mask={`url(#${lineart})`}
          />
        </g>
      </g>
      <rect
        className="identity-reveal-flood"
        width={INK_VIEW.width}
        height={INK_VIEW.height}
        mask={`url(#${flood})`}
      />
    </svg>
  );
}

type ArtKind = 'lineart' | 'background';

/**
 * Decodes the reveal's two images (the CSS draws them; these probes report what CSS cannot): a
 * failure is logged and that layer stays empty. `first` waits for both before it plays.
 */
function useRevealArtReady(art: RevealArt, entrance: RevealEntrance, gameType: GameType): boolean {
  const [ready, setReady] = useState(entrance === 'review');
  useEffect(() => {
    let current = true;
    const images: readonly (readonly [ArtKind, RevealAssetImage])[] = [
      ['lineart', art.lineart],
      ['background', art.background],
    ];
    const decodes = images.map(([kind, image]) => {
      const probe = new Image();
      probe.src = image.url;
      if (entrance === 'first' && !probe.complete) {
        revealLog.info('开牌等待图片解码', {
          gameType,
          assetId: image.assetId,
          kind,
          url: image.url,
          entrance,
        });
      }
      return probe.decode().catch((error: unknown) => {
        assetLog.warn('开牌图片加载失败', {
          gameType,
          assetId: image.assetId,
          kind,
          url: image.url,
          entrance,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    });
    void Promise.all(decodes).then(() => {
      if (current) setReady(true);
    });
    return () => {
      current = false;
    };
  }, [art, entrance, gameType]);
  return ready;
}

function IdentityRevealScene({
  open,
  entrance,
  role,
  art,
  face,
  gameType,
  seat,
  acknowledgeBlocked,
  onAcknowledge,
  testIds,
  confirmRef,
}: Omit<IdentityRevealDialogProps, 'onExitComplete'> & {
  readonly confirmRef: RefObject<HTMLButtonElement | null>;
}) {
  const ready = useRevealArtReady(art, entrance, gameType);
  const [confirmEnabled, setConfirmEnabled] = useState(entrance === 'review');
  const acknowledgedRef = useRef(false);
  const text = toFaceText(face, role, seat);

  // When the reveal opened, read after commit and only for the log below. `performance.now()`
  // shares its time origin with `document.timeline`, the clock the keyframes run on.
  const openedAtRef = useRef(0);
  useEffect(() => {
    openedAtRef.current = performance.now();
  }, []);

  // A first reveal closed before 「知道了」 (the seat or the game changed under it).
  useEffect(() => {
    if (!open && entrance === 'first' && !acknowledgedRef.current) {
      revealLog.info('首次开牌在确认前关闭', {
        gameType,
        seat,
        elapsedMs: Math.round(performance.now() - openedAtRef.current),
      });
    }
  }, [open, entrance, gameType, seat]);

  const handleConfirmEntered = (event: AnimationEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) setConfirmEnabled(true);
  };

  const acknowledge = () => {
    if (!confirmEnabled) return;
    acknowledgedRef.current = true;
    onAcknowledge();
  };

  return (
    <div
      className="identity-reveal-scene"
      data-entrance={entrance}
      data-ready={ready}
      style={{
        '--identity-reveal-background': `url("${art.background.url}")`,
      }}
    >
      <div className="identity-reveal-ink" aria-hidden />
      <div className="identity-reveal-band" aria-hidden />
      <div className="identity-reveal-band-rule" aria-hidden />
      <div className="identity-reveal-stage">
        <div className="identity-reveal-top">
          <dl className="identity-reveal-info">
            {text.rows.map((row, index) => (
              <div key={row.label} className="identity-reveal-info-row">
                <dt style={{ '--identity-reveal-order': index * 2 }}>{row.label}</dt>
                <dd
                  data-emphasis={row.emphasis}
                  data-testid={row.testId}
                  style={{ '--identity-reveal-order': index * 2 + 1 }}
                >
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
          {/* Before the card, so the dealt card leaves over the deck. */}
          <div className="identity-reveal-deck" aria-hidden>
            <span className="identity-reveal-back" />
            <span className="identity-reveal-back" />
            <span className="identity-reveal-back" />
          </div>
          <div className="identity-reveal-card">
            <div className="identity-reveal-flip">
              <div className="identity-reveal-front">
                <div className="identity-reveal-art">
                  {face.kind === 'role' ? (
                    <RolePortrait image={face.portrait} size="reveal" />
                  ) : (
                    <span className="identity-reveal-glyph" aria-hidden>
                      {text.glyph}
                    </span>
                  )}
                  <span className="identity-reveal-glint" aria-hidden />
                </div>
                <IdentityRevealCorners />
                <AppDialog.Title asChild>
                  <h1
                    className="identity-reveal-plate"
                    data-face={face.kind === 'role' ? 'role' : 'word'}
                    data-testid={testIds.name}
                  >
                    {text.plate}
                  </h1>
                </AppDialog.Title>
              </div>
              <div className="identity-reveal-back" aria-hidden />
            </div>
          </div>
        </div>
        <IdentitySkillBox fields={role.description} playsEntrance={entrance === 'first' && ready} />
        <div className="identity-reveal-confirm" onAnimationEnd={handleConfirmEntered}>
          <span className="identity-reveal-confirm-key">
            <Button
              ref={confirmRef}
              fullWidth
              loading={acknowledgeBlocked}
              aria-disabled={!confirmEnabled}
              onClick={acknowledge}
              data-testid={TESTIDS.roleCardConfirmButton}
            >
              知道了
            </Button>
          </span>
        </div>
      </div>
      <div className="identity-reveal-paper" aria-hidden>
        <IdentityRevealInk lineartUrl={art.lineart.url} />
        <p className="identity-reveal-title">{text.title}</p>
      </div>
    </div>
  );
}

export function IdentityRevealDialog({ onExitComplete, ...sceneProps }: IdentityRevealDialogProps) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  return (
    <AppDialog.Root
      open={sceneProps.open}
      lazyMount
      unmountOnExit
      onExitComplete={onExitComplete}
      closeOnEscape={false}
      closeOnInteractOutside={false}
      initialFocusEl={() => confirmRef.current}
    >
      <AppDialog.Portal>
        <AppDialog.Backdrop tone="scrim" />
        <AppDialog.Positioner placement="fill">
          <AppDialog.Content
            className="identity-reveal"
            motion="pop-exit"
            data-testid={sceneProps.testIds.dialog}
          >
            <IdentityRevealScene {...sceneProps} confirmRef={confirmRef} />
          </AppDialog.Content>
        </AppDialog.Positioner>
      </AppDialog.Portal>
    </AppDialog.Root>
  );
}
