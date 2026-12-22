/** Authoritative Story Relay state; plain text only, without IO. */

import type { GameConfigSchema } from '../../../platform/config/configSchema';
import { isValidConfig } from '../../../platform/config/configSchema';
import type { BaseGameState } from '../../../platform/protocol/roomSnapshot';
import {
  RELAY_WORD_DEFAULTS,
  type RelayWordConfig,
  relayWordFields,
} from '../../../platform/room/relay/words';
import type { RoomSeatProfile } from '../../../platform/room/roster';
import {
  countOccupiedSeats,
  findRosterSeatByUserId,
  type RosterMap,
  type SeatOccupant,
} from '../../../platform/room/seating';

export const STORY_RELAY_GAME_TYPE = 'storyrelay' as const;
export const STORY_RELAY_MIN_PLAYERS = 4;
export const STORY_RELAY_MAX_PLAYERS = 20;
export const STORY_RELAY_TEXT_MAX_LENGTH = 50;
export const STORY_RELAY_TEXT_MAX_CODE_UNITS = 512;
const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'grapheme' });

export function getStoryRelayTextGraphemeCount(text: string): number {
  return Array.from(segmenter.segment(text)).length;
}

export function truncateStoryRelayText(text: string): string {
  // Each grapheme occupies at least one UTF-16 code unit.
  if (text.length <= STORY_RELAY_TEXT_MAX_LENGTH) return text;

  let count = 0;
  for (const { index, segment } of segmenter.segment(text)) {
    if (
      count === STORY_RELAY_TEXT_MAX_LENGTH ||
      index + segment.length > STORY_RELAY_TEXT_MAX_CODE_UNITS
    )
      return text.slice(0, index);
    count += 1;
  }
  return text;
}

export function isValidStoryRelayText(text: string): boolean {
  return (
    text.length <= STORY_RELAY_TEXT_MAX_CODE_UNITS &&
    text.trim().length > 0 &&
    truncateStoryRelayText(text) === text
  );
}

export const STORY_RELAY_WRITING_DURATIONS = [45, 60, 90, 120, 180, null] as const;
export const STORY_RELAY_TRANSITION_DURATIONS = [0, 3, 5, 10] as const;
export const STORY_RELAY_GALLERY_DURATIONS = [5, 10, 15, 20, 30, null] as const;
export const STORY_RELAY_PHASES = [
  'lobby',
  'dealing',
  'answering',
  'settling',
  'transition',
  'gallery',
  'ended',
] as const;

export interface StoryRelayConfig extends RelayWordConfig {
  readonly numberOfPlayers: number;
  readonly writingDurationSeconds: (typeof STORY_RELAY_WRITING_DURATIONS)[number];
  readonly transitionDurationSeconds: (typeof STORY_RELAY_TRANSITION_DURATIONS)[number];
  readonly galleryItemDurationSeconds: (typeof STORY_RELAY_GALLERY_DURATIONS)[number];
}

export const DEFAULT_STORY_RELAY_CONFIG: StoryRelayConfig = {
  numberOfPlayers: 6,
  ...RELAY_WORD_DEFAULTS,
  writingDurationSeconds: 90,
  transitionDurationSeconds: 3,
  galleryItemDurationSeconds: 5,
};

export const STORY_RELAY_CONFIG_SCHEMA: GameConfigSchema<StoryRelayConfig> = {
  fields: {
    numberOfPlayers: {
      kind: 'count',
      label: '玩家人数',
      min: STORY_RELAY_MIN_PLAYERS,
      max: STORY_RELAY_MAX_PLAYERS,
    },
    ...relayWordFields('自由出题'),
    writingDurationSeconds: {
      kind: 'duration',
      label: '写作时间',
      values: STORY_RELAY_WRITING_DURATIONS,
    },
    transitionDurationSeconds: {
      kind: 'duration',
      label: '每棒间隔',
      values: STORY_RELAY_TRANSITION_DURATIONS,
    },
    galleryItemDurationSeconds: {
      kind: 'duration',
      label: '每段停留',
      hint: '每段先播放揭晓动画，再停留所选时间',
      values: STORY_RELAY_GALLERY_DURATIONS,
      nullLabel: '手动翻页',
    },
  },
  defaults: DEFAULT_STORY_RELAY_CONFIG,
  validate: () => null,
};

export interface StoryRelayHumanSeat extends SeatOccupant {
  readonly profile: RoomSeatProfile;
}

export type StoryRelayEntry = {
  readonly id: string;
  readonly authorSeat: number;
  readonly submittedAt: number;
} & ({ readonly kind: 'text'; readonly text: string } | { readonly kind: 'empty' });

export interface StoryRelayChain {
  readonly id: string;
  readonly originSeat: number;
  readonly entries: readonly StoryRelayEntry[];
}

export interface StoryRelayGallery {
  readonly position: number;
  readonly revealedPosition: number;
  readonly isPlaying: boolean;
  readonly remainingMs: number | null;
  readonly revealStartedAt: number | null;
  readonly revealDurationMs: number;
}

export interface StoryRelayState extends BaseGameState<typeof STORY_RELAY_GAME_TYPE> {
  readonly phase: (typeof STORY_RELAY_PHASES)[number];
  readonly phaseRevision: number;
  readonly config: StoryRelayConfig;
  readonly roster: RosterMap<StoryRelayHumanSeat>;
  readonly roundNumber: number;
  readonly roundId: string | null;
  readonly promptWords: readonly string[];
  readonly dealFailed: boolean;
  readonly startedAt: number | null;
  readonly participants: readonly {
    readonly seat: number;
    readonly displayName: string;
    readonly userId: string | null;
  }[];
  readonly seatOrder: readonly number[];
  readonly stepOffsets: readonly number[];
  readonly stepIndex: number;
  readonly deadlineAt: number | null;
  readonly readySeats: readonly number[];
  readonly chains: readonly StoryRelayChain[];
  readonly gallery: StoryRelayGallery | null;
  readonly revealSettlementPending: boolean;
  readonly completedAt: number | null;
}

export interface StoryRelayTask {
  readonly promptChoices: readonly string[];
  readonly roundId: string;
  readonly stepIndex: number;
  readonly chainId: string;
  readonly authorSeat: number;
  readonly previousEntry:
    { readonly kind: 'text'; readonly text: string } | { readonly kind: 'empty' } | null;
  readonly isSubmitted: boolean;
}

/** Checks supported lobby settings without replacing invalid values. */
export function isValidStoryRelayConfig(config: StoryRelayConfig): boolean {
  return isValidConfig(STORY_RELAY_CONFIG_SCHEMA, config);
}

/** Counts occupied seats (humans and bots). */
export function getStoryRelayOccupiedSeatCount(state: StoryRelayState): number {
  return countOccupiedSeats(state.roster);
}

/** Returns the seat held by a user, or null when they hold no seat. */
export function getStoryRelayUserSeat(state: StoryRelayState, userId: string): number | null {
  return findRosterSeatByUserId(state.roster, state.config.numberOfPlayers, userId);
}
