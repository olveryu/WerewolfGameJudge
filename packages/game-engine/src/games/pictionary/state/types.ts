/** Authoritative compact state for Pictionary relay rooms. */

import type { GameConfigSchema } from '../../../platform/config/configSchema';
import { isValidConfig, stageLimitField } from '../../../platform/config/configSchema';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from '../../../platform/drawing/replay';
import type { PictionaryGameType } from '../../../platform/protocol/gameTypes';
import type { BaseGameState } from '../../../platform/protocol/roomSnapshot';
import { RELAY_GALLERY_ITEM_DURATIONS, type RelayPhase } from '../../../platform/room/relay/types';
import {
  RELAY_WORD_DEFAULTS,
  type RelayWordConfig,
  relayWordFields,
} from '../../../platform/room/relay/words';
import type { RoomProfileUpdate, RoomSeatProfile } from '../../../platform/room/roster';
import {
  countOccupiedSeats,
  findRosterSeatByUserId,
  isRoomFull,
  type RosterMap,
  type SeatOccupant,
} from '../../../platform/room/seating';

export const PICTIONARY_MIN_PLAYERS = 4;
export const PICTIONARY_DEFAULT_PLAYERS = 6;
export const PICTIONARY_MAX_PLAYERS = 20;
export const PICTIONARY_TEXT_MAX_LENGTH = 512;
export const PICTIONARY_DRAWING_WIDTH = CANVAS_WIDTH;
export const PICTIONARY_DRAWING_HEIGHT = CANVAS_HEIGHT;
export const PICTIONARY_DRAWING_MAX_BYTES = 2 * 1024 * 1024;

export const PICTIONARY_TRANSITION_DURATIONS = [0, 3, 5, 10, 15] as const;
export const PICTIONARY_GALLERY_ITEM_DURATIONS = RELAY_GALLERY_ITEM_DURATIONS;

export type PictionaryTransitionDuration = (typeof PICTIONARY_TRANSITION_DURATIONS)[number];
export type PictionaryGalleryItemDuration = (typeof PICTIONARY_GALLERY_ITEM_DURATIONS)[number];
export type PictionaryPhase = RelayPhase;
export type PictionaryExpectedEntryKind = 'text' | 'drawing';

export interface PictionaryConfig extends RelayWordConfig {
  readonly numberOfPlayers: number;
  readonly stageLimitSeconds: number | null;
  readonly transitionDurationSeconds: PictionaryTransitionDuration;
  readonly galleryItemDurationSeconds: PictionaryGalleryItemDuration;
}

export const DEFAULT_PICTIONARY_CONFIG: PictionaryConfig = {
  numberOfPlayers: PICTIONARY_DEFAULT_PLAYERS,
  ...RELAY_WORD_DEFAULTS,
  stageLimitSeconds: null,
  transitionDurationSeconds: 5,
  galleryItemDurationSeconds: 5,
};

export const PICTIONARY_CONFIG_SCHEMA: GameConfigSchema<PictionaryConfig> = {
  fields: {
    numberOfPlayers: {
      kind: 'count',
      label: '玩家人数',
      min: PICTIONARY_MIN_PLAYERS,
      max: PICTIONARY_MAX_PLAYERS,
    },
    ...relayWordFields('玩家出题'),
    stageLimitSeconds: stageLimitField('每棒限时'),
    transitionDurationSeconds: {
      kind: 'duration',
      label: '每棒间隔',
      hint: '给大家留一点换手时间',
      values: PICTIONARY_TRANSITION_DURATIONS,
    },
    galleryItemDurationSeconds: {
      kind: 'duration',
      label: '揭晓后停留',
      hint: '每幅揭晓动画结束后开始计时，每本末尾等房主继续',
      values: PICTIONARY_GALLERY_ITEM_DURATIONS,
    },
  },
  defaults: DEFAULT_PICTIONARY_CONFIG,
  validate: () => null,
};

export type PictionarySeatProfile = RoomSeatProfile;
export type PictionaryProfileUpdate = RoomProfileUpdate;

export interface PictionaryHumanSeat extends SeatOccupant {
  readonly profile: PictionarySeatProfile;
}

export interface PictionaryMedia {
  readonly objectKey: string;
  readonly contentType: 'image/png';
  readonly width: typeof PICTIONARY_DRAWING_WIDTH;
  readonly height: typeof PICTIONARY_DRAWING_HEIGHT;
  readonly byteLength: number;
  readonly sha256: string;
  readonly replay: {
    readonly objectKey: string;
    readonly byteLength: number;
    readonly sha256: string;
    readonly durationMs: number;
  } | null;
}

export interface PictionaryTextEntry {
  readonly kind: 'text';
  readonly id: string;
  readonly authorSeat: number;
  readonly text: string;
  readonly submittedAt: number;
}

export interface PictionaryDrawingEntry {
  readonly kind: 'drawing';
  readonly id: string;
  readonly authorSeat: number;
  readonly media: PictionaryMedia;
  readonly submittedAt: number;
}

export interface PictionaryMissedEntry {
  readonly kind: 'missed';
  readonly timedOut?: true;
  readonly id: string;
  readonly authorSeat: number;
  readonly expectedKind: PictionaryExpectedEntryKind;
}

export type PictionaryEntry = PictionaryTextEntry | PictionaryDrawingEntry | PictionaryMissedEntry;

export interface PictionaryParticipant {
  readonly seat: number;
  readonly displayName: string;
  readonly userId: string | null;
}

export interface PictionaryChain {
  readonly id: string;
  readonly originSeat: number;
  readonly entries: readonly PictionaryEntry[];
}

export interface PictionaryDrawingReservation {
  readonly submissionId: string;
  readonly entryId: string;
  readonly chainId: string;
  readonly authorSeat: number;
  readonly reservedAt: number;
  readonly uploadDeadlineAt: number | null;
}

export interface PictionaryGalleryState {
  readonly chainIndex: number;
  readonly entryIndex: number;
  readonly isPlaying: boolean;
  readonly revealedPosition: number;
  readonly remainingMs: number | null;
  readonly revealStartedAt: number | null;
  readonly revealDurationMs: number;
}

export interface PictionaryState extends BaseGameState<PictionaryGameType> {
  readonly phase: PictionaryPhase;
  readonly phaseRevision: number;
  readonly config: PictionaryConfig;
  readonly roster: RosterMap<PictionaryHumanSeat>;
  readonly roundNumber: number;
  readonly roundId: string | null;
  readonly promptWords: readonly string[];
  readonly dealFailed: boolean;
  readonly participants: readonly PictionaryParticipant[];
  readonly seatOrder: readonly number[];
  readonly stepOffsets: readonly number[];
  readonly stepIndex: number;
  readonly deadlineAt: number | null;
  /** Seats with an accepted submission for the current answering step. */
  readonly readySeats: readonly number[];
  readonly reservations: readonly PictionaryDrawingReservation[];
  readonly chains: readonly PictionaryChain[];
  readonly gallery: PictionaryGalleryState | null;
  readonly revealSettlementPending: boolean;
}

export interface PictionaryTask {
  readonly promptChoices: readonly string[];
  readonly chainIndex: number;
  readonly chain: PictionaryChain;
  readonly expectedKind: PictionaryExpectedEntryKind;
  readonly previousEntry: PictionaryEntry | null;
}

const PICTIONARY_GRAPHEME_SEGMENTER = new Intl.Segmenter('zh-CN', {
  granularity: 'grapheme',
});
const C0_CONTROL_CHARACTER_END = 0x1f;
const DELETE_CONTROL_CHARACTER = 0x7f;
const C1_CONTROL_CHARACTER_END = 0x9f;

export function getPictionaryTextGraphemeCount(value: string): number {
  return Array.from(PICTIONARY_GRAPHEME_SEGMENTER.segment(value)).length;
}

export function hasPictionaryForbiddenControlCharacter(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined) {
      throw new Error('[FAIL-FAST] Iterated Pictionary character has no code point');
    }
    if (
      codePoint <= C0_CONTROL_CHARACTER_END ||
      (codePoint >= DELETE_CONTROL_CHARACTER && codePoint <= C1_CONTROL_CHARACTER_END)
    ) {
      return true;
    }
  }
  return false;
}

export function isValidPictionaryText(value: string): boolean {
  return value.length > 0 && value.length <= PICTIONARY_TEXT_MAX_LENGTH;
}

export function isValidPictionaryConfig(config: PictionaryConfig): boolean {
  return isValidConfig(PICTIONARY_CONFIG_SCHEMA, config);
}

export function getPictionaryExpectedKind(stepIndex: number): PictionaryExpectedEntryKind {
  return stepIndex % 2 === 0 ? 'text' : 'drawing';
}

export function getPictionaryRelayStepCount(numberOfPlayers: number): number {
  return numberOfPlayers;
}

/** Whether the current relay step is the round's last one (the gallery follows it). */
export function isPictionaryFinalStep(
  state: Pick<PictionaryState, 'stepIndex' | 'config'>,
): boolean {
  return state.stepIndex + 1 === getPictionaryRelayStepCount(state.config.numberOfPlayers);
}

/** Returns the seat held by a user, or null when they hold no seat. */
export function getPictionaryUserSeat(state: PictionaryState, userId: string): number | null {
  return findRosterSeatByUserId(state.roster, state.config.numberOfPlayers, userId);
}

export function getPictionaryOccupiedSeatCount(state: PictionaryState): number {
  return countOccupiedSeats(state.roster);
}

export function isPictionaryRoomFull(state: PictionaryState): boolean {
  return isRoomFull(state.roster, state.config.numberOfPlayers);
}
