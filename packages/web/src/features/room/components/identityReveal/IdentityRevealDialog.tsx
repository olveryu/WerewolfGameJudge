/**
 * The one identity card: every game's own view of its identity, first and on review, and every
 * role introduction (a board role, an encyclopedia entry, a public view).
 *
 * `first` plays the fixed ~5 s sequence (ink blooms on paper, ink closes in, the card is dealt and
 * flipped, the details slide in) and cannot be skipped: no Escape, no outside press, and 「知道了」
 * stays `aria-disabled` until its own entrance keyframe ends. `review` fades the same dwell frame
 * in and the key works at once. `intro` is that dwell frame as a look: it fades in once its scene
 * has decoded, closes on 「关闭」 or Escape, and carries the entry's own keys (AI 攻略, 加入/移出板子);
 * it has no line art (its type holds only the scene), so it never draws or loads one. Every role
 * and game shares one palette and one timeline (`theme/motion.ts` IDENTITY_REVEAL_TIMELINE,
 * `theme/colors.ts` revealColors): the faction is written, never coloured. The exit is the shared
 * dialog exit (`motion="pop-exit"`).
 *
 * Motion is CSS alone (IdentityRevealDialog.css); the script writes only custom properties and
 * reads `animationend` to unlock the key, never a timer.
 */
import './IdentityRevealDialog.css';

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { type AnimationEvent, type RefObject, useEffect, useId, useRef, useState } from 'react';

import { AppDialog } from '@/components/AppDialog';
import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { useSubmitKey } from '@/components/keyGroup';
import type { KeySpec } from '@/components/keyPress';
import { RolePortrait, type RolePortraitImage } from '@/components/RolePortrait';
import { SegmentedChoice } from '@/components/Tabs';
import { decodedImage } from '@/platform/assets/preload';
import { TESTIDS } from '@/testids';
import { createCorsImage } from '@/utils/corsImage';
import { assetLog, log } from '@/utils/logger';
import IconSparklesOutline from '~icons/ion/sparkles-outline';

import type { DescriptionField } from '../../model/DescriptionField';
import { IdentitySkillBox } from './IdentitySkillBox';
import {
  INK_FOCUS,
  type InkDiscId,
  REVEAL_INK_EDGES,
  type RevealArt,
  type RevealAssetImage,
} from './revealAssets';

const revealLog = log.extend('IdentityReveal');

/** How the own identity opens: frozen when it opens (`first` until the view is on record). */
export type RevealEntrance = 'first' | 'review';

/** The own identity, first or on review: its line art, its seat and the 「知道了」 key. */
interface RevealAcknowledgeEntry {
  readonly art: RevealArt;
  /** The effective seat (0-based): log context and the undercover takeover row. */
  readonly seat: number;
  /**
   * 「知道了」: a submit key of the enclosing group while the view is still to be recorded (the
   * group draws it busy or held, and the card stays until the work closes it), or an open key.
   */
  readonly acknowledgeKey: KeySpec;
}

/**
 * The keys an introduction carries beside 「关闭」: none, AI 攻略 (while an AI chat is mounted), or
 * the config screen's board key, the card's one filled key, with AI 攻略 when a chat is mounted.
 */
export type IntroActions =
  | { readonly kind: 'none' }
  | { readonly kind: 'ai'; readonly onAskAI: () => void }
  | {
      readonly kind: 'board';
      readonly onAskAI: (() => void) | null;
      readonly selected: boolean;
      /** 加入板子 / 移出板子: it edits the board draft, so it freezes with the draft (`DraftFieldset`). */
      readonly onToggle: () => void;
    };

/** How the card opens. An introduction is not on a seat and has no line art. */
export type RevealEntry =
  | ({ readonly kind: 'first' } & RevealAcknowledgeEntry)
  | ({ readonly kind: 'review' } & RevealAcknowledgeEntry)
  | {
      readonly kind: 'intro';
      readonly background: RevealAssetImage;
      readonly actions: IntroActions;
      readonly onClose: () => void;
    };

/**
 * A left-column text row beside the card: a faction, a count, the round's word. `word` writes the
 * value in the reveal's word sizes (the round's word on a public view, a long name).
 */
export interface RevealTextDetail {
  readonly kind: 'text';
  readonly label: string;
  readonly value: string | readonly string[];
  /** The e2e handle on the value, where a game's page object reads it (the fibking word). */
  readonly valueTestId: string | null;
  readonly emphasis: 'plain' | 'word';
}

/** One variant a board slot can take (the config screen's 女巫 / 毒师). */
export interface RevealVariantOption {
  readonly id: string;
  readonly label: string;
  readonly testId: string;
}

/** The left column's variant switch: a slot has its base role and exactly one variant. */
export interface RevealVariantDetail {
  readonly kind: 'variant';
  readonly label: string;
  readonly options: readonly RevealVariantOption[];
  readonly selectedId: string;
  readonly onSelect: (id: string) => void;
}

export type RevealDetail = RevealTextDetail | RevealVariantDetail;

/**
 * What a glyph card's plate says. `name`: the identity's name. `label`: a fixed word, for names
 * that run past the plate's one line (a toolbox identity's runs to 20 characters); the dialog is
 * still named by the identity, which the information area then writes out.
 */
export type GlyphPlate =
  { readonly kind: 'name' } | { readonly kind: 'label'; readonly text: string };

/**
 * The card face and its facts: a role card, a glyph card (an identity with no portrait: a
 * fibking public view, a toolbox identity), or the undercover word card (a civilian and the
 * undercover see the same card; the blank knows it is blank). `takeover` is the undercover card's
 * one extra row, shown while the viewer drives a bot's seat.
 */
export type RevealFace =
  | {
      readonly kind: 'role';
      readonly portrait: RolePortraitImage;
      /** Facts beside or below the card, as the game declares them. */
      readonly details: readonly RevealDetail[];
      /**
       * The row the plate does not say and the dialog announces (its description): the round's
       * word on a fibking card, or none. It follows `details`; one slot, so one row at most.
       */
      readonly news: RevealTextDetail | null;
    }
  | {
      readonly kind: 'glyph';
      /** The one character the card shows in place of a portrait. */
      readonly glyph: string;
      readonly plate: GlyphPlate;
      /** The row the dialog announces; it leads the left column, `details` follow it. */
      readonly news: RevealTextDetail | null;
      readonly details: readonly RevealDetail[];
    }
  | { readonly kind: 'undercoverWord'; readonly word: string; readonly takeover: boolean }
  | { readonly kind: 'undercoverBlank'; readonly takeover: boolean };

/**
 * The identity as the card draws it: the shown name and its sections (at least one), nothing
 * else. No id reaches the card (a disguise's id is its real identity) and no faction (anti-peek);
 * the logs carry this shown name and each picture's asset id.
 */
export interface IdentityRevealRole {
  readonly name: string;
  readonly description: readonly DescriptionField[];
}

/** What a game's adapter hands the card for its own identity. */
export interface IdentityRevealContent {
  readonly role: IdentityRevealRole;
  readonly art: RevealArt;
  readonly face: RevealFace;
}

/** What a game's adapter hands the card for an introduction: the scene, never line art. */
export interface IdentityIntroContent {
  readonly role: IdentityRevealRole;
  readonly background: RevealAssetImage;
  readonly face: RevealFace;
}

/** Public role introductions whose portrait also identifies a configuration card. */
export interface PortraitIntroContent extends IdentityIntroContent {
  readonly face: Extract<RevealFace, { kind: 'role' }>;
}

export interface IdentityRevealDialogProps {
  readonly open: boolean;
  readonly entry: RevealEntry;
  readonly role: IdentityRevealRole;
  readonly face: RevealFace;
  /** Log context, the same as RolePortraitImage's. */
  readonly gameType: GameType;
  readonly onExitComplete: () => void;
  /**
   * The e2e handles each game already uses: the dialog surface and the identity's text — a role's
   * name on the plate, an undercover word in the left column (its plate only says 「你的词」).
   */
  readonly testIds: { readonly dialog: string; readonly name: string };
}

/** The handles of a role introduction (a board role, an encyclopedia entry). */
export const ROLE_INTRO_TEST_IDS = {
  dialog: TESTIDS.roleCardModal,
  name: TESTIDS.roleCardName,
} as const;

/** An introduction with no keys beside 「关闭」. */
export const NO_INTRO_ACTIONS: IntroActions = { kind: 'none' };

/** The blank's word: it has none, and knows it. */
const BLANK_WORD = '你是白板';

/**
 * The undercover word card's plate: the card is named, never the word. A word runs to 16
 * characters and the 208px card holds about five on one line, so the word lives only in the left
 * column, which wraps it; every word card looks the same whatever the word's length.
 */
const WORD_CARD_PLATE = '你的词';

/**
 * The ink stage's title on every undercover word card, the blank's included: a player does not
 * know whether they are a civilian or the undercover, and the three must look the same to anyone
 * glancing over, so the title names no identity.
 */
const UNDERCOVER_INK_TITLE = '？？？';

/** A word longer than this takes the smaller size in the 142px left column. */
const LONG_WORD_LENGTH = 3;

interface FaceText {
  /** The name plate on the card, and the dialog's name unless `plateLabel` names it. */
  readonly plate: string;
  /** The dialog's name when the plate shows a fixed word in place of the identity's name. */
  readonly plateLabel: string | null;
  /** The identity's e2e handle on the plate, or null when a row carries it. */
  readonly plateTestId: string | null;
  /** Whether the plate names a role (its title size) or a word card or glyph card. */
  readonly plateFace: 'role' | 'word';
  /** The ink title over the bloom. */
  readonly title: string;
  /** The character a card with no portrait shows. */
  readonly glyph: string | null;
  /**
   * The left column top to bottom: `lead`, then `description` (the one row that describes the
   * dialog, aria-describedby, when the plate does not say it), then `trail`.
   */
  readonly lead: readonly InfoRow[];
  readonly description: TextRow | null;
  readonly trail: readonly InfoRow[];
}

interface TextRow {
  readonly kind: 'text';
  readonly label: string;
  readonly value: string | readonly string[];
  readonly emphasis: 'plain' | 'word' | 'long-word';
  readonly testId: string | null;
}

type InfoRow = TextRow | RevealVariantDetail;

/** Who the card shows, for the logs: the game and the identity's shown name (never an id). */
interface CardContext {
  readonly gameType: GameType;
  readonly name: string;
}

function wordEmphasis(word: string): TextRow['emphasis'] {
  return [...word].length > LONG_WORD_LENGTH ? 'long-word' : 'word';
}

function takeoverRow(takeover: boolean, seat: number | null): readonly InfoRow[] {
  if (!takeover) return [];
  if (seat === null) {
    throw new Error('[FAIL-FAST] An undercover takeover row needs the seat it drives');
  }
  return [
    {
      kind: 'text',
      label: '接管提示',
      value: `正在接管 ${seat + 1} 号 · 机器人`,
      emphasis: 'plain',
      testId: null,
    },
  ];
}

function textRow(detail: RevealTextDetail): TextRow {
  return {
    kind: 'text',
    label: detail.label,
    value: detail.value,
    emphasis:
      detail.emphasis === 'word' && typeof detail.value === 'string'
        ? wordEmphasis(detail.value)
        : 'plain',
    testId: detail.valueTestId,
  };
}

/** A variant switch offers its base role and its one variant, one of them chosen. */
function variantRow(detail: RevealVariantDetail, context: CardContext): RevealVariantDetail {
  const ids = detail.options.map((option) => option.id);
  if (detail.options.length !== 2 || !ids.includes(detail.selectedId)) {
    revealLog.error('变体切换不是恰好两个选项之一', {
      gameType: context.gameType,
      name: context.name,
      options: ids,
      selectedId: detail.selectedId,
    });
    throw new Error(
      `[FAIL-FAST] ${context.gameType} ${context.name}: a variant switch needs exactly two options, one chosen (got ${ids.join(', ')}; chosen ${detail.selectedId})`,
    );
  }
  return detail;
}

function detailRow(detail: RevealDetail, context: CardContext): InfoRow {
  return detail.kind === 'text' ? textRow(detail) : variantRow(detail, context);
}

function toFaceText(
  face: RevealFace,
  role: IdentityRevealRole,
  seat: number | null,
  nameTestId: string,
  gameType: GameType,
): FaceText {
  const context: CardContext = { gameType, name: role.name };
  switch (face.kind) {
    case 'role':
      return {
        plate: role.name,
        plateLabel: null,
        plateTestId: nameTestId,
        plateFace: 'role',
        title: role.name,
        glyph: null,
        lead: face.details.map((detail) => detailRow(detail, context)),
        description: face.news === null ? null : textRow(face.news),
        trail: [],
      };
    case 'glyph':
      return {
        plate: face.plate.kind === 'name' ? role.name : face.plate.text,
        plateLabel: face.plate.kind === 'name' ? null : role.name,
        plateTestId: nameTestId,
        plateFace: 'word',
        title: role.name,
        glyph: face.glyph,
        lead: [],
        description: face.news === null ? null : textRow(face.news),
        trail: face.details.map((detail) => detailRow(detail, context)),
      };
    case 'undercoverWord':
      return {
        plate: WORD_CARD_PLATE,
        plateLabel: null,
        plateTestId: null,
        plateFace: 'word',
        title: UNDERCOVER_INK_TITLE,
        glyph: '?',
        lead: [{ kind: 'text', label: '身份', value: '?', emphasis: 'plain', testId: null }],
        // The plate only names the card; the word is what the dialog tells.
        description: {
          kind: 'text',
          label: '你的词',
          value: face.word,
          emphasis: wordEmphasis(face.word),
          testId: nameTestId,
        },
        trail: takeoverRow(face.takeover, seat),
      };
    case 'undercoverBlank':
      return {
        plate: BLANK_WORD,
        plateLabel: null,
        plateTestId: null,
        plateFace: 'word',
        title: UNDERCOVER_INK_TITLE,
        glyph: '白',
        lead: [
          { kind: 'text', label: '身份', value: '白板', emphasis: 'plain', testId: null },
          {
            kind: 'text',
            label: '你的词',
            value: BLANK_WORD,
            emphasis: 'long-word',
            testId: nameTestId,
          },
        ],
        // The plate already says 「你是白板」.
        description: null,
        trail: takeoverRow(face.takeover, seat),
      };
    default: {
      const unreachable: never = face;
      throw new Error(`[FAIL-FAST] Unknown reveal face ${JSON.stringify(unreachable)}`);
    }
  }
}

/** The left column in order, the description row marked: at most one, from its one slot. */
function infoRows(
  text: FaceText,
): readonly { readonly row: InfoRow; readonly describesDialog: boolean }[] {
  return [
    ...text.lead.map((row) => ({ row, describesDialog: false })),
    ...(text.description === null ? [] : [{ row: text.description, describesDialog: true }]),
    ...text.trail.map((row) => ({ row, describesDialog: false })),
  ];
}

/**
 * The ink's drawing space (the 390×780 design, sliced to cover any screen) and the line art's box;
 * the discs' place is the bake's (revealAssets INK_FOCUS, REVEAL_INK_EDGES).
 */
const INK_VIEW = { width: 390, height: 780 } as const;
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

/** Four inked corners printed from one stamp, with an id scoped to the card. */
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
          <path d="M3 38 1 3 39 1 32 4 4 5Z" fill="currentColor" />
          <path
            d="M7 32 9 9 32 7M6 17 14 16 16 6"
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
          <path d="M12 21 18 19 21 12 23 18 29 20 22 22 19 29 17 23Z" fill="currentColor" />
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
 * The ink layer: the line art blooming through a frayed disc, then the ink closing in through a
 * frayed hole. Each disc is the approved v6 frayed circle baked into a picture
 * (`scripts/reveal-art/bake-ink-edges.mjs`, revealAssets REVEAL_INK_EDGES): the motion only
 * scales it (IdentityRevealDialog.css). The discs reach past the screen by design; a live SVG
 * filter on them was not painted at all by iOS WebKit at DPR 3 (scripts/reveal-art/README.md
 * 「墨晕边缘」). Mounted once `ready`: a first view's entrance starts there, after the art has
 * decoded; a review is `ready` from the start and plays no entrance, so the layer is mounted but
 * its paper stays undrawn (opacity 0), as it does for a first view under reduced motion. Ids are
 * per instance.
 */
function IdentityRevealInk({ lineartUrl }: { readonly lineartUrl: string }) {
  const id = useId();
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
          <InkDisc className="identity-reveal-bloom-dot" disc="bloom" />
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
            crossOrigin="anonymous"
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
          <InkDisc className="identity-reveal-flood-hole" disc="hole" />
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

const INK_DISC_IDS: readonly InkDiscId[] = ['bloom', 'hole'];

/** One baked frayed disc, centred on the ink's focus (its square is the bake's own). */
function InkDisc({ className, disc }: { readonly className: string; readonly disc: InkDiscId }) {
  const { url, reach } = REVEAL_INK_EDGES[disc];
  return (
    <image
      crossOrigin="anonymous"
      className={className}
      href={url}
      x={INK_FOCUS.x - reach}
      y={INK_FOCUS.y - reach}
      width={2 * reach}
      height={2 * reach}
    />
  );
}

type ArtKind = 'lineart' | 'background' | 'ink' | 'portrait';

/** One picture the entry draws, by the primitives its decode depends on. */
interface ArtImage {
  readonly kind: ArtKind;
  readonly assetId: string;
  readonly url: string;
}

/**
 * Decodes the entry's images (the CSS and the ink layer draw them; these probes report what they
 * cannot) and a role card's portrait. `first` waits for its line art, scene, ink and portrait
 * before it plays, so the dwell (shown at once under reduced motion) never opens on an empty
 * card; an introduction waits for its scene and portrait before it fades in (outside a room
 * nothing preloaded them); `review` reopens art its first view decoded. A failed line art, scene
 * or disc is logged and that layer stays empty; a failed portrait is only noted here, its warning
 * is `RolePortrait`'s own. Readiness belongs to the pictures it was decoded for: an introduction
 * whose scene or portrait changes (a variant on the config screen) waits again for the new ones.
 */
function useRevealArtReady(
  entry: RevealEntry,
  /** The role card's portrait to decode; `null` for a text or glyph face. */
  rolePortrait: RolePortraitImage | null,
  context: CardContext,
): boolean {
  const { gameType, name } = context;
  const kind = entry.kind;
  const background = entry.kind === 'intro' ? entry.background : entry.art.background;
  const lineart = entry.kind === 'intro' ? null : entry.art.lineart;
  const backgroundId = background.assetId;
  const backgroundUrl = background.url;
  const lineartId = lineart?.assetId ?? null;
  const lineartUrl = lineart?.url ?? null;
  const portraitId = rolePortrait?.roleId ?? null;
  const portraitUrl = rolePortrait?.url ?? null;
  const artKey = `${backgroundUrl} ${lineartUrl ?? ''} ${portraitUrl ?? ''}`;
  const [decodedKey, setDecodedKey] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    const images: ArtImage[] = [{ kind: 'background', assetId: backgroundId, url: backgroundUrl }];
    if (lineartId !== null && lineartUrl !== null) {
      images.unshift({ kind: 'lineart', assetId: lineartId, url: lineartUrl });
      for (const disc of INK_DISC_IDS) {
        images.push({ kind: 'ink', assetId: `ink-${disc}`, url: REVEAL_INK_EDGES[disc].url });
      }
    }
    if (portraitId !== null && portraitUrl !== null) {
      images.push({ kind: 'portrait', assetId: portraitId, url: portraitUrl });
    }
    const decodes = images.map((image) => {
      const probe = decodedImage(image.url) ?? createCorsImage(image.url);
      if (kind !== 'review' && !probe.complete) {
        revealLog.info(kind === 'first' ? '开牌等待图片解码' : '角色介绍等待图片解码', {
          gameType,
          name,
          assetId: image.assetId,
          kind: image.kind,
          url: image.url,
          entrance: kind,
        });
      }
      return probe.decode().catch((error: unknown) => {
        const fields = {
          gameType,
          name,
          assetId: image.assetId,
          kind: image.kind,
          url: image.url,
          entrance: kind,
        };
        if (image.kind === 'portrait') {
          revealLog.info(
            kind === 'intro' ? '角色介绍卡面立绘未解码，照常显示' : '开牌卡面立绘未解码，照常开牌',
            fields,
            error,
          );
        } else {
          assetLog.warn(
            kind === 'intro' ? '角色介绍图片加载失败' : '开牌图片加载失败',
            fields,
            error,
          );
        }
      });
    });
    void Promise.all(decodes).then(() => {
      // `review` is ready from the start; its decodes only report failures.
      if (current && kind !== 'review') setDecodedKey(artKey);
    });
    return () => {
      current = false;
    };
  }, [
    kind,
    gameType,
    name,
    artKey,
    backgroundId,
    backgroundUrl,
    lineartId,
    lineartUrl,
    portraitId,
    portraitUrl,
  ]);
  return kind === 'review' || decodedKey === artKey;
}

/**
 * 「知道了」: the own identity's one key, unlocked by its entrance keyframe. A submit key reads its
 * look from its group (busy while it records the view, held while another command runs); the
 * entrance gate routes its press, the way the action zone's armed confirmation does.
 */
function AcknowledgeKey({
  entry,
  keyRef,
  enabled,
  onAcknowledged,
}: {
  readonly entry: Extract<RevealEntry, { kind: 'first' | 'review' }>;
  readonly keyRef: RefObject<HTMLButtonElement | null>;
  readonly enabled: boolean;
  /** Notes the acknowledgement for the close log, before the key's own press runs. */
  readonly onAcknowledged: () => void;
}) {
  const { acknowledgeKey } = entry;
  const submitPress = useSubmitKey(acknowledgeKey.submit);
  const press = submitPress === null ? acknowledgeKey.onClick : submitPress.onClick;
  return (
    <span className="identity-reveal-confirm-key">
      <Button
        ref={keyRef}
        fullWidth
        variant="stage-primary"
        data-brush
        look={submitPress?.look}
        aria-disabled={!enabled}
        onClick={() => {
          if (!enabled) return;
          onAcknowledged();
          press?.();
        }}
        data-testid={TESTIDS.roleCardConfirmButton}
      >
        知道了
      </Button>
    </span>
  );
}

/**
 * An introduction's keys, 「关闭」 always first: stage keys on the ink, and the board key the one
 * filled key, the only one that changes anything.
 */
function IntroKeys({
  entry,
  keyRef,
}: {
  readonly entry: Extract<RevealEntry, { kind: 'intro' }>;
  readonly keyRef: RefObject<HTMLButtonElement | null>;
}) {
  const { actions } = entry;
  const onAskAI = actions.kind === 'none' ? null : actions.onAskAI;
  return (
    <>
      <span className="identity-reveal-confirm-key">
        <Button
          ref={keyRef}
          variant="stage-secondary"
          data-brush
          fullWidth
          onClick={entry.onClose}
          data-testid={TESTIDS.roleIntroCloseButton}
        >
          关闭
        </Button>
      </span>
      {onAskAI !== null && (
        <span className="identity-reveal-confirm-key">
          <Button
            variant="stage-secondary"
            data-brush
            fullWidth
            onClick={onAskAI}
            data-testid={TESTIDS.roleIntroAskAIButton}
          >
            <IconSparklesOutline aria-hidden />
            AI 攻略
          </Button>
        </span>
      )}
      {actions.kind === 'board' && (
        <span className="identity-reveal-confirm-key">
          <DraftFieldset legend="板子角色">
            <Button
              fullWidth
              variant="stage-primary"
              data-brush
              onClick={actions.onToggle}
              data-testid={TESTIDS.configRoleBoardAction}
            >
              {actions.selected ? '移出板子' : '加入板子'}
            </Button>
          </DraftFieldset>
        </span>
      )}
    </>
  );
}

function introKeyCount(actions: IntroActions): number {
  switch (actions.kind) {
    case 'none':
      return 1;
    case 'ai':
      return 2;
    case 'board':
      return actions.onAskAI === null ? 2 : 3;
  }
}

/**
 * A row's value as a bare `<dd>` element, not a component: `AppDialog.Description asChild`
 * merges its id onto this element directly, so the word can describe the dialog.
 */
function infoValue(row: InfoRow, order: number) {
  if (row.kind === 'variant') {
    return (
      <dd data-emphasis="plain" style={{ '--identity-reveal-order': order }}>
        <SegmentedChoice
          label={row.label}
          value={row.selectedId}
          options={row.options.map((option) => ({
            value: option.id,
            label: option.label,
            testId: option.testId,
          }))}
          onValueChange={row.onSelect}
          orientation="vertical"
          surface="stage"
        />
      </dd>
    );
  }
  return (
    <dd
      data-emphasis={row.emphasis}
      data-testid={row.testId}
      style={{ '--identity-reveal-order': order }}
    >
      {typeof row.value === 'string' ? (
        row.value
      ) : (
        <span className="reading-tags">
          {row.value.map((tag) => (
            <span key={tag}>{tag}</span>
          ))}
        </span>
      )}
    </dd>
  );
}

function IdentityRevealScene({
  open,
  entry,
  role,
  face,
  gameType,
  testIds,
  keyRef,
}: Omit<IdentityRevealDialogProps, 'onExitComplete'> & {
  readonly keyRef: RefObject<HTMLButtonElement | null>;
}) {
  const ready = useRevealArtReady(entry, face.kind === 'role' ? face.portrait : null, {
    gameType,
    name: role.name,
  });
  const [confirmEnabled, setConfirmEnabled] = useState(entry.kind !== 'first');
  const acknowledgedRef = useRef(false);
  const seat = entry.kind === 'intro' ? null : entry.seat;
  const text = toFaceText(face, role, seat, testIds.name, gameType);
  const background = entry.kind === 'intro' ? entry.background : entry.art.background;

  // When the reveal opened, read after commit and only for the log below. `performance.now()`
  // shares its time origin with `document.timeline`, the clock the keyframes run on.
  const openedAtRef = useRef(0);
  useEffect(() => {
    openedAtRef.current = performance.now();
  }, []);

  // A first reveal closed before 「知道了」 (the seat or the game changed under it).
  useEffect(() => {
    if (!open && entry.kind === 'first' && !acknowledgedRef.current) {
      revealLog.info('首次开牌在确认前关闭', {
        gameType,
        seat,
        elapsedMs: Math.round(performance.now() - openedAtRef.current),
      });
    }
  }, [open, entry.kind, gameType, seat]);

  const handleConfirmEntered = (event: AnimationEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) setConfirmEnabled(true);
  };

  const noteAcknowledged = () => {
    acknowledgedRef.current = true;
  };

  return (
    <div className="identity-reveal-scene" data-entrance={entry.kind} data-ready={ready}>
      <div className="identity-reveal-ink" aria-hidden />
      <div className="identity-reveal-band" aria-hidden />
      <div className="identity-reveal-band-rule" aria-hidden />
      <div className="identity-reveal-stage">
        <div className="identity-reveal-top">
          <dl className="identity-reveal-info">
            {infoRows(text).map(({ row, describesDialog }, index) => {
              const value = infoValue(row, index * 2 + 1);
              return (
                <div key={row.label} className="identity-reveal-info-row">
                  <dt style={{ '--identity-reveal-order': index * 2 }}>{row.label}</dt>
                  {describesDialog ? (
                    <AppDialog.Description asChild>{value}</AppDialog.Description>
                  ) : (
                    value
                  )}
                </div>
              );
            })}
          </dl>
          <div className="identity-reveal-pile">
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
                    {/* An element, not a CSS background: a CSS url() loads no-cors, and the room
                      preload decodes this same asset in CORS mode. */}
                    <span className="identity-reveal-scenery" aria-hidden>
                      <img
                        className="identity-reveal-scenery-image"
                        crossOrigin="anonymous"
                        src={background.url}
                        alt=""
                      />
                    </span>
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
                  <AppDialog.Title
                    className="identity-reveal-plate"
                    data-face={text.plateFace}
                    data-testid={text.plateTestId}
                  >
                    {text.plateLabel === null ? (
                      text.plate
                    ) : (
                      // The plate's word is seen; the identity's name is what is read.
                      <>
                        <span aria-hidden>{text.plate}</span>
                        <span className="visually-hidden">{text.plateLabel}</span>
                      </>
                    )}
                  </AppDialog.Title>
                </div>
                <div className="identity-reveal-back" aria-hidden />
              </div>
            </div>
          </div>
        </div>
        <IdentitySkillBox
          fields={role.description}
          playsEntrance={entry.kind === 'first' && ready}
        />
        <div
          className="identity-reveal-confirm"
          data-keys={entry.kind === 'intro' ? introKeyCount(entry.actions) : 1}
          onAnimationEnd={handleConfirmEntered}
        >
          {entry.kind === 'intro' ? (
            <IntroKeys entry={entry} keyRef={keyRef} />
          ) : (
            <AcknowledgeKey
              entry={entry}
              keyRef={keyRef}
              enabled={confirmEnabled}
              onAcknowledged={noteAcknowledged}
            />
          )}
        </div>
      </div>
      {entry.kind !== 'intro' && (
        <div className="identity-reveal-paper" aria-hidden>
          {ready && <IdentityRevealInk lineartUrl={entry.art.lineart.url} />}
          <p className="identity-reveal-title">{text.title}</p>
        </div>
      )}
    </div>
  );
}

export function IdentityRevealDialog({ onExitComplete, ...sceneProps }: IdentityRevealDialogProps) {
  const keyRef = useRef<HTMLButtonElement>(null);
  const { entry } = sceneProps;
  const isIntro = entry.kind === 'intro';
  return (
    <AppDialog.Root
      open={sceneProps.open}
      logName="IdentityRevealDialog"
      lazyMount
      unmountOnExit
      onExitComplete={onExitComplete}
      // An introduction is a look: Escape closes it. The own identity closes only on 「知道了」.
      closeOnEscape={isIntro}
      closeOnInteractOutside={false}
      onOpenChange={(details) => {
        if (!details.open && entry.kind === 'intro') entry.onClose();
      }}
      initialFocusEl={() => keyRef.current}
    >
      <AppDialog.Portal>
        <AppDialog.Backdrop tone="scrim" />
        <AppDialog.Positioner placement="fill">
          <AppDialog.Content
            className="identity-reveal"
            motion="pop-exit"
            data-testid={sceneProps.testIds.dialog}
          >
            <IdentityRevealScene {...sceneProps} keyRef={keyRef} />
          </AppDialog.Content>
        </AppDialog.Positioner>
      </AppDialog.Portal>
    </AppDialog.Root>
  );
}

/**
 * A role's introduction from a game's adapter output: the card's `intro` entry. Controlled by the caller's `open`; a caller whose role clears on close
 * holds it with `useOverlayContent`.
 */
export function RoleIntroDialog({
  open,
  onExitComplete,
  intro,
  gameType,
  actions,
  onClose,
  testIds,
}: {
  readonly open: boolean;
  readonly onExitComplete: () => void;
  readonly intro: IdentityIntroContent;
  readonly gameType: GameType;
  readonly actions: IntroActions;
  readonly onClose: () => void;
  /** `ROLE_INTRO_TEST_IDS`, or a view's own handles (the fibking public view). */
  readonly testIds: IdentityRevealDialogProps['testIds'];
}) {
  return (
    <IdentityRevealDialog
      open={open}
      onExitComplete={onExitComplete}
      entry={{ kind: 'intro', background: intro.background, actions, onClose }}
      role={intro.role}
      face={intro.face}
      gameType={gameType}
      testIds={testIds}
    />
  );
}
