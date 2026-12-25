/**
 * Forehead network view: the only shape a client receives, built from allowed fields.
 *
 * The authoritative state never leaves the Worker. A viewer who is still guessing gets the 24
 * cards without any mark on their own one; seats of other players carry only public progress.
 */

import { z } from 'zod';

import { parseConfig } from '../../../platform/config/parseConfig';
import {
  finishObject,
  parseChoice,
  parseInteger,
  parseNonEmptyString,
  parseObject,
} from '../../../platform/protocol/runtimeDecoder';
import {
  createStateInvariant,
  type StateInvariant,
} from '../../../platform/protocol/stateInvariant';
import { parseRoomRoster } from '../../../platform/room/roster';
import { type ForeheadTheme, isForeheadThemeCard } from '../domain/cards';
import { FOREHEAD_SEAT_STATUSES, type ForeheadSeatStatus } from '../domain/progress';
import { foreheadResultSchema, foreheadThemesSchema } from './schemas';
import {
  FOREHEAD_CANDIDATE_COUNT,
  FOREHEAD_CONFIG_SCHEMA,
  FOREHEAD_GAME_TYPE,
  FOREHEAD_MAX_PLAYERS,
  FOREHEAD_MIN_PLAYERS,
  FOREHEAD_PHASES,
  FOREHEAD_TURN_STEPS,
  type ForeheadResult,
  type ForeheadRoomBase,
  type ForeheadTurnStep,
} from './types';

/** One participant as everyone sees it. */
export interface ForeheadBoardSeat {
  readonly seat: number;
  readonly displayName: string;
  readonly isBot: boolean;
  readonly status: ForeheadSeatStatus;
  readonly isRemoved: boolean;
  /** 🍅 so far: questions asked and rejected guesses together. */
  readonly penalty: number;
  /**
   * Cards the seat has put aside, crossed out by hand or guessed wrong. Only the count is public;
   * which cards they are is never on the board.
   */
  readonly ruledOutCount: number;
}

export interface ForeheadBoard {
  readonly themes: readonly ForeheadTheme[];
  readonly lap: number;
  readonly turnSequence: number;
  readonly currentSeat: number;
  /** Where the acting seat stands in its turn. */
  readonly step: ForeheadTurnStep;
  readonly seats: readonly ForeheadBoardSeat[];
}

export interface ForeheadIdentity {
  readonly seat: number;
  readonly cardId: string;
}

/** The cards of one seat the viewer may act for, and everyone else's identity. */
interface ForeheadSeatCards {
  readonly seat: number;
  readonly candidateIds: readonly string[];
  readonly wrongIds: readonly string[];
  /** The cards the seat crossed out for itself. */
  readonly excludedIds: readonly string[];
  readonly others: readonly ForeheadIdentity[];
}

/**
 * The private part of one seat the viewer may act for. Once solved, the cards it guessed from
 * stay on screen as it left them while it helps the others; no guess is left.
 */
export type ForeheadSeatPanel =
  | (ForeheadSeatCards & { readonly kind: 'active' })
  | (ForeheadSeatCards & { readonly kind: 'solved'; readonly cardId: string });

/** What the viewer's own account may see: a seat panel, or public progress only. */
export type ForeheadSelfView =
  { readonly kind: 'spectator' } | { readonly kind: 'removed' } | ForeheadSeatPanel;

export type ForeheadViewPhase =
  | { readonly kind: 'lobby'; readonly endedWithoutSolver: boolean }
  | {
      readonly kind: 'playing';
      readonly board: ForeheadBoard;
      readonly self: ForeheadSelfView;
      /** The host's test seats, by seat; empty for everyone else and in every human-only game. */
      readonly controlled: readonly ForeheadSeatPanel[];
    }
  | { readonly kind: 'ended'; readonly result: ForeheadResult };

export interface ForeheadView extends ForeheadRoomBase {
  readonly phase: ForeheadViewPhase;
}

const invariant: StateInvariant = createStateInvariant('Forehead view');

const seatSchema = z
  .int()
  .min(0)
  .max(FOREHEAD_MAX_PLAYERS - 1);
const cardIdSchema = z.string().min(1);
const othersSchema = z
  .array(z.strictObject({ seat: seatSchema, cardId: cardIdSchema }))
  .max(FOREHEAD_MAX_PLAYERS - 1);
const candidateIdsSchema = z
  .array(cardIdSchema)
  .min(FOREHEAD_CANDIDATE_COUNT)
  // A shielded test seat holds one card more.
  .max(FOREHEAD_CANDIDATE_COUNT + 1);
const seatCardsShape = {
  seat: seatSchema,
  candidateIds: candidateIdsSchema,
  wrongIds: z.array(cardIdSchema).max(FOREHEAD_CANDIDATE_COUNT),
  excludedIds: z.array(cardIdSchema).max(FOREHEAD_CANDIDATE_COUNT + 1),
  others: othersSchema,
};
const seatPanelSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('active'), ...seatCardsShape }),
  z.strictObject({ kind: z.literal('solved'), cardId: cardIdSchema, ...seatCardsShape }),
]);
const boardSchema = z.strictObject({
  themes: foreheadThemesSchema,
  lap: z.int().positive(),
  turnSequence: z.int().positive(),
  currentSeat: seatSchema,
  step: z.enum(FOREHEAD_TURN_STEPS),
  seats: z
    .array(
      z.strictObject({
        seat: seatSchema,
        displayName: z.string().min(1),
        isBot: z.boolean(),
        status: z.enum(FOREHEAD_SEAT_STATUSES),
        isRemoved: z.boolean(),
        penalty: z.int().nonnegative(),
        ruledOutCount: z.int().nonnegative(),
      }),
    )
    .min(FOREHEAD_MIN_PLAYERS)
    .max(FOREHEAD_MAX_PLAYERS),
});
const playingSchema = z.strictObject({
  kind: z.literal('playing'),
  board: boardSchema,
  self: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('spectator') }),
    z.strictObject({ kind: z.literal('removed') }),
    ...seatPanelSchema.options,
  ]),
  controlled: z.array(seatPanelSchema).max(FOREHEAD_MAX_PLAYERS),
});

function assertPanel(panel: ForeheadSeatPanel, board: ForeheadBoard): void {
  const seats = new Set(board.seats.map((entry) => entry.seat));
  invariant(seats.has(panel.seat), 'panel seat');
  const otherSeats = panel.others.map((entry) => entry.seat);
  invariant(
    new Set(otherSeats).size === otherSeats.length &&
      otherSeats.every((seat) => seat !== panel.seat && seats.has(seat)),
    'panel others',
  );
  const cards = [...panel.others.map((entry) => entry.cardId), ...panel.candidateIds];
  invariant(
    new Set(cards).size === cards.length &&
      cards.every((cardId) => isForeheadThemeCard(board.themes, cardId)),
    'panel cards',
  );
  const marked = [...panel.wrongIds, ...panel.excludedIds];
  invariant(
    new Set(marked).size === marked.length &&
      marked.every((cardId) => panel.candidateIds.includes(cardId)),
    'panel marked cards',
  );
  invariant(
    board.seats.find((entry) => entry.seat === panel.seat)?.ruledOutCount === marked.length,
    'panel marked count',
  );
  if (panel.kind === 'active') return;
  invariant(
    panel.candidateIds.includes(panel.cardId) && !marked.includes(panel.cardId),
    'panel own card',
  );
}

function parseViewPhase(value: unknown, path: string): ForeheadViewPhase {
  const raw = parseObject(value, path);
  switch (parseChoice(raw.kind, `${path}.kind`, FOREHEAD_PHASES)) {
    case 'lobby':
      return z
        .strictObject({ kind: z.literal('lobby'), endedWithoutSolver: z.boolean() })
        .parse(raw);
    case 'playing': {
      const phase = playingSchema.parse(raw);
      if (phase.self.kind !== 'spectator' && phase.self.kind !== 'removed') {
        assertPanel(phase.self, phase.board);
      }
      phase.controlled.forEach((panel) => assertPanel(panel, phase.board));
      return phase;
    }
    case 'ended':
      return z.strictObject({ kind: z.literal('ended'), result: foreheadResultSchema }).parse(raw);
  }
}

/** Restores a network view and rejects unknown or malformed fields. */
export function parseForeheadView(value: unknown): ForeheadView {
  const path = 'ForeheadView';
  const raw = parseObject(value, path);
  return finishObject(
    raw,
    {
      gameType: parseChoice(raw.gameType, `${path}.gameType`, [FOREHEAD_GAME_TYPE]),
      roomCode: parseNonEmptyString(raw.roomCode, `${path}.roomCode`),
      hostUserId: parseNonEmptyString(raw.hostUserId, `${path}.hostUserId`),
      config: parseConfig(FOREHEAD_CONFIG_SCHEMA, raw.config, `${path}.config`),
      roster: parseRoomRoster(raw.roster, `${path}.roster`),
      gameSequence: parseInteger(raw.gameSequence, `${path}.gameSequence`),
      phase: parseViewPhase(raw.phase, `${path}.phase`),
    },
    path,
  );
}
