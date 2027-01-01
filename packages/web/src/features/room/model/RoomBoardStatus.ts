import type { IoniconName } from '@/components/icons/IonIcon';

import {
  requireSeatPlayer,
  type RoomSeatDataSource,
  type RoomSeatPlayer,
} from './RoomSeatDataSource';

/** A public portrait for a disclosed seat, never the player's role or selection state. */
export function publicSeatPortrait(source: RoomSeatDataSource, seat: number) {
  return publicPlayerPortrait(requireSeatPlayer(source, seat));
}

/** Limit the public payload to the occupant and their optional avatar. */
export function publicPlayerPortrait(player: RoomSeatPlayer) {
  return {
    occupant: player.occupant,
    ...(player.avatarUrl === undefined ? {} : { avatarUrl: player.avatarUrl }),
  };
}

/**
 * How a track space reads: settled for the good side (`success`) or the bad side (`fail`), the
 * one in play, or still ahead. The settled states fill the space with the side's tone (primary /
 * danger), so the fill is derived from the state and can never disagree with it.
 */
export type RoomTrackCellState = 'success' | 'fail' | 'current' | 'upcoming';

/** A read-only rule explanation the shell opens when a track space is pressed. */
export interface RoomTrackDetail {
  readonly title: string;
  readonly focus: string;
  readonly instructions: readonly string[];
  readonly aside: string | null;
}

/** One round space of a public track, e.g. a mission or a policy slot. */
export interface RoomTrackCell {
  readonly illustration?: string;
  readonly key: string;
  readonly state: RoomTrackCellState;
  /** The one value inside the circle: Avalon's team size, Hitler's slot number. */
  readonly value: string;
  /** A rule or round label below the space; null when there is none. */
  readonly caption: string | null;
  /** The whole space for a screen reader, state included, e.g. "任务1，2人，失败". */
  readonly accessibleLabel: string;
  /** Null when the space has no rule to explain; otherwise it is drawn as a button. */
  readonly detail: RoomTrackDetail | null;
}

/** One progress dot, e.g. a proposal attempt or a failed election. */
export interface RoomTrackDot {
  readonly key: string;
  readonly state: RoomTrackCellState;
  readonly accessibleLabel: string;
}

/**
 * A public track: a heading over a row of round spaces, or a row of progress dots with one
 * summary line ("第 2 / 5 次 · 第 5 次自动通过").
 */
export type RoomTrack = {
  readonly key: string;
  readonly heading: string;
  readonly accessibleLabel: string;
} & (
  | {
      readonly layout: 'cells';
      /** An enacted policy counts for either side; only a round can succeed or fail. */
      readonly settlement: 'outcome' | 'enactment';
      readonly cells: readonly RoomTrackCell[];
    }
  | { readonly layout: 'dots'; readonly dots: readonly RoomTrackDot[]; readonly summary: string }
  | {
      readonly layout: 'lineup';
      readonly illustration: string | null;
      readonly positionsLabel?: string;
      readonly leader: Pick<RoomSeatPlayer, 'occupant' | 'avatarUrl'>;
      /** Public positions, not interactive seat targets. */
      readonly positions: readonly { readonly key: string; readonly label: string | null }[];
    }
);

/**
 * A game's status for the one status bar above the seat board, as data only: no React content,
 * so a game can never draw a second bar or its own lines inside this one. Audio narration and
 * seat selection replace its message line and hide its progress, keeping everything else.
 */
export interface RoomBoardStatusModel {
  readonly paper?: {
    readonly kind: 'brief' | 'result' | 'plain';
    readonly hint?: string;
    readonly landscape?: string;
    readonly drawing?: 'lake' | 'sword';
    readonly illustration?: string;
    readonly verdict?: { readonly reason: string; readonly tone: 'good' | 'evil' };
  };
  /** Null falls back to the shell's phase label. */
  readonly context: string | null;
  readonly contextHeading?: string;
  /** Structured messages wrap between runs, preserving explicit spaces. */
  readonly message: string | readonly string[] | null;
  /** Submission count or its replacement once the reveal is scheduled. */
  readonly progress: string | RoomTally | { readonly deadlineAt: number } | null;
  readonly pendingSeats: PendingSubmissions | null;
  /** Null falls back to the shell's status icon. */
  readonly icon: IoniconName | null;
  /** Public tracks at the bottom of the bar, such as missions or policies. */
  readonly tracks: readonly RoomTrack[];
  /** A secondary line under the tracks, such as the latest public result. */
  readonly footnote: string | null;
  readonly testId?: string;
  readonly contextTestId?: string;
  readonly footnoteTestId?: string;
}

/**
 * A public text line the shell keeps inside the one status bar in every phase, with or without a
 * game `boardStatus` (e.g. a dawn announcement). Text only: the shell renders the line.
 */
export interface RoomStatusNotice {
  readonly key: string;
  readonly text: string;
}

export type RoomTally = { readonly current: number } & (
  | { readonly label: '已入座'; readonly total?: number; readonly unit: '人' }
  | { readonly label: '已查看'; readonly total: number; readonly unit: '人' }
  | { readonly label: '已投'; readonly total: number; readonly unit: '票' }
  | { readonly label?: never; readonly total: number; readonly unit: '步' }
  | { readonly label?: never; readonly total?: never; readonly unit: '秒' }
);

/** The open dialog owns the reveal timer; closing it hands the same deadline to the board. */
export function boardRevealProgress(
  tally: string | RoomTally,
  deadlineAt: number | null,
  dialogOpen: boolean,
): RoomBoardStatusModel['progress'] {
  if (deadlineAt === null) return tally;
  return dialogOpen ? null : { deadlineAt };
}

/** Only votes collapse when every eligible voter is pending. Card plays list the team. */
export type PendingSubmissions = {
  readonly seats: readonly number[];
  readonly testId?: string;
} & ({ readonly kind: 'vote'; readonly eligibleCount: number } | { readonly kind: 'play' });
