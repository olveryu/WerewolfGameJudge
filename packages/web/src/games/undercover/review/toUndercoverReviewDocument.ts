/**
 * The undercover review document: how the round concluded, its facts, the
 * identity wall and the elimination order.
 */

import {
  getUndercoverRoleCounts,
  UNDERCOVER_ROLE_NAMES,
  type UndercoverConfig,
  type UndercoverRole,
  type UndercoverRound,
  type UndercoverState,
} from '@game-judge/game-engine/games/undercover/public';

import { getRoomProfileTarget } from '@/features/room/model/getRoomProfileTarget';
import { createAdultWordsSettingRow } from '@/features/room/model/RoomGameSetting';
import { reviewConfiguration } from '@/features/room/review/reviewConfiguration';
import type {
  ReviewBlock,
  ReviewRosterRow,
  ReviewStamp,
  ReviewTimelineStep,
  ReviewTone,
  RoomReviewDocument,
} from '@/features/room/review/types';

import { getRolePortrait } from '../assets/roleAvatars';
import { isUndercoverRole } from '../room/components/UndercoverRoleCardAdapter';
import { formatUndercoverBlankMode } from '../room/undercoverCopy';
import { createUndercoverBoardInfoSections } from '../room/undercoverRoomAdapter';
import { wordPair } from '../room/wordPair';

// The state carries no round ordinal, so the kicker names the round 本局.
const KICKER = '本局 · 终局';
const PAGE_KEY = 'round';
const IDENTITIES_TITLE = '全员身份';
const ELIMINATIONS_TITLE = '出局顺序';
const ROSTER_ALIVE = '存活';

const ROLE_TONES: Readonly<Record<UndercoverRole, ReviewTone>> = {
  civilian: 'good',
  undercover: 'evil',
  blank: 'special',
};

/** How the reviewed round concluded. */
export interface UndercoverRoundConclusion {
  readonly kind: 'won';
  readonly winner: UndercoverRole;
}

/** The facts of one concluded round. */
export interface UndercoverReviewInput {
  readonly round: UndercoverRound;
  readonly conclusion: UndercoverRoundConclusion;
  readonly config: UndercoverConfig;
  readonly roster: UndercoverState['roster'];
  readonly roomCode: string;
}

type Revelation = UndercoverRound['revelations'][number];

/** The caption of the revelation at a 0-based index: 第 k 个出局. */
function eliminationCaption(index: number): string {
  return `第 ${index + 1} 个出局`;
}

function seatName(roster: UndercoverState['roster'], seat: number): string {
  const target = getRoomProfileTarget(roster, seat);
  if (target === null) {
    throw new Error(`[FAIL-FAST] Undercover review seat ${seat} holds no player`);
  }
  return target.rosterName;
}

function heroBlock(round: UndercoverRound, winner: UndercoverRole): ReviewBlock {
  const stamps: ReviewStamp[] = round.revelations.map((revelation, index) => ({
    seat: revelation.seat,
    tone: 'out',
    title: UNDERCOVER_ROLE_NAMES[revelation.role],
    caption: eliminationCaption(index),
    note: null,
  }));
  return {
    kind: 'hero',
    headline: [{ kind: 'text', text: `${UNDERCOVER_ROLE_NAMES[winner]}获胜` }],
    tone: ROLE_TONES[winner],
    stamps,
    byline: null,
  };
}

function rosterRows(
  round: UndercoverRound,
  roster: UndercoverState['roster'],
): readonly ReviewRosterRow[] {
  return round.roles.map((role, seat) => {
    const order = round.revelations.findIndex((revelation) => revelation.seat === seat);
    const isOut = order >= 0;
    return {
      seat,
      seatTone: isOut ? 'out' : ROLE_TONES[role],
      name: seatName(roster, seat),
      role: UNDERCOVER_ROLE_NAMES[role],
      portrait: getRolePortrait(role),
      status: isOut ? eliminationCaption(order) : ROSTER_ALIVE,
      statusTone: isOut ? 'out' : 'muted',
      isOut,
    };
  });
}

function eliminationStep(revelation: Revelation): ReviewTimelineStep {
  const tone = ROLE_TONES[revelation.role];
  return {
    title: null,
    tone,
    lines: [
      [
        { kind: 'seat', seat: revelation.seat, tone: 'out' },
        { kind: 'tag', text: UNDERCOVER_ROLE_NAMES[revelation.role], tone },
      ],
    ],
  };
}

/** The one-page review of a completed round. */
export function toUndercoverReviewDocument(input: UndercoverReviewInput): RoomReviewDocument {
  const { round, conclusion, roster, roomCode } = input;
  const { numberOfPlayers, hasBlank } = input.config;
  const blocks: ReviewBlock[] = [
    { kind: 'section', title: '本局配置' },
    reviewConfiguration(
      createUndercoverBoardInfoSections({
        hasBlank,
        roleCounts: getUndercoverRoleCounts(numberOfPlayers, hasBlank),
      }),
      (id) => {
        if (!isUndercoverRole(id)) throw new Error(`[FAIL-FAST] Invalid undercover role ${id}`);
        return getRolePortrait(id);
      },
      [
        { icon: 'cards', label: '白板模式', value: formatUndercoverBlankMode(hasBlank) },
        createAdultWordsSettingRow(input.config),
      ],
    ),
    heroBlock(round, conclusion.winner),
    { kind: 'words', entry: wordPair(round) },
  ];
  if (round.revelations.length > 0) {
    blocks.push(
      { kind: 'section', title: ELIMINATIONS_TITLE },
      { kind: 'timeline', steps: round.revelations.map(eliminationStep) },
    );
  }
  blocks.push(
    { kind: 'section', title: IDENTITIES_TITLE },
    { kind: 'roster', columns: 1, rows: rosterRows(round, roster) },
  );
  return {
    roundKey: round.roundId,
    kicker: KICKER,
    fileStem: `undercover-${roomCode}`,
    pages: [{ key: PAGE_KEY, label: null, blocks }],
  };
}
