/**
 * Stage content model (docs/room-stage-layout-design.md): the information bar a game
 * gives the shell for its in-play phases, and the roster grouping shared by the bar's roster chip
 * and its sheet. Pure data; the shell renders it.
 */

import type { ActionDrawing } from '@/components/ActionArt';
import type { TeamTone } from '@/theme/colors';

import { rankingAvatarForPlayer, type RoomRankingAvatar } from './rankingAvatar';
import { isRoomPlayerActionModelEmpty } from './RoomPlayerActions';
import type { RoomSeatDataSource, RoomSeatStatusBadge } from './RoomSeatDataSource';
import type { RoomShellModel } from './RoomShellModel';

export function artistChip(seats: RoomSeatDataSource, seat: number): RoomStageChip {
  const { player } = seats.getSeat(seat);
  if (!player) throw new Error(`[FAIL-FAST] Missing artist at seat ${seat}`);
  return {
    key: 'artist',
    label: `${player.displayName} 作画`,
    avatar: rankingAvatarForPlayer(player),
    tone: 'neutral',
    detail: null,
  };
}

/**
 * A seat's hand-in state on the shared seat board and roster sheet: done reads success, still
 * working reads muted. Working on one's entry is the normal state of the phase, not a warning
 * (warning stays for what needs attention). `groupRoomStageRoster` groups by `success` alone, so
 * the grouping is unchanged.
 */
export function submissionStatusBadge(
  labels: { readonly done: string; readonly pending: string },
  isDone: boolean,
): RoomSeatStatusBadge {
  return isDone
    ? { label: labels.done, tone: 'success' }
    : { label: labels.pending, tone: 'muted' };
}

/** Seconds at or below which the stage countdown turns red. */
export const ROOM_STAGE_URGENT_SECONDS = 10;

/** A game information chip (step, round, word hint, score), rendered in order. */
export interface RoomStageChip {
  readonly avatar?: RoomRankingAvatar;
  readonly key: string;
  readonly label: string;
  /** Secondary text after the label (the word length beside a hint); null when there is none. */
  readonly detail: string | null;
  readonly tone: 'neutral' | 'accent';
  /** A leading relay chip illustrates the same step it names, independently of any timer. */
  readonly progress?: { readonly current: number; readonly total: number };
  /**
   * A shorter label the bar falls back to when its row runs out of room, with the words a screen
   * reader says at every width (the full label and the short one are both hidden from it). Without
   * it the chip never shortens.
   */
  readonly compact?: { readonly label: string; readonly spoken: string };
}

/** Both relays count from one on screen, using their own engine's step count. */
export function relayStepChip(stepIndex: number, total: number): RoomStageChip {
  const current = stepIndex + 1;
  if (!Number.isInteger(stepIndex) || !Number.isInteger(total) || current < 1 || current > total) {
    throw new Error(`[FAIL-FAST] Invalid relay step ${current}/${total}`);
  }
  return {
    key: 'step',
    label: `第 ${current}/${total} 棒`,
    detail: null,
    tone: 'neutral',
    progress: { current, total },
  };
}

/** The stage countdown; the shell renders a chip and, when the total is known, a thin bar. */
export interface RoomStageTimerModel {
  /** What the countdown runs for (「作答」「作画」「结算」), read by assistive technology. */
  readonly label: string;
  /** Null means the phase has no time limit: the chip reads 「不限时」 and no bar renders. */
  readonly remainingSeconds: number | null;
  /** Full phase length for the bar; null renders the chip without a bar. */
  readonly totalSeconds: number | null;
}

/** The roster chip and the sheet it opens. */
export interface RoomStageRosterModel {
  readonly illustrated?: boolean;
  readonly progressArt?: ActionDrawing;
  /** While settling, replace the progress label without losing access to the roster. */
  readonly settlementSeconds?: number | null;
  readonly settlementVerb?: '揭晓' | '结算';
  /** The chip text, a game-computed summary such as 「已完成 2/5」. */
  readonly chipLabel: string;
  /** The sheet heading. */
  readonly title: string;
  /** How the sheet splits the rows into titled sections. */
  readonly sections: RoomStageRosterSections;
  /** Status text for a seat that carries no status badge. */
  readonly pendingLabel: string;
}

export interface RoomStageHudModel {
  /** Keep the shared roster beside the primary task even when secondary controls are present. */
  readonly rosterPlacement?: 'primary';
  /** Leading game chips, before the roster chip. */
  readonly chips: readonly RoomStageChip[];
  readonly roster: RoomStageRosterModel | null;
  readonly timer: RoomStageTimerModel | null;
  /**
   * Personal information in the secondary row, beside the optional game-owned action.
   * Without either, the roster stays in the primary row and no secondary row renders.
   */
  readonly secondaryChips: readonly RoomStageChip[];
}

/**
 * How the roster sheet sections its rows. `progress`: by each seat's progress (acting, pending,
 * done). `teams`: by team, every occupied seat in exactly one team. Either way each row keeps its
 * own progress group, which decides whether a bot may still be taken over.
 */
export type RoomStageRosterSections =
  | {
      readonly kind: 'progress';
      /** The ledger marks self by seat number. Its headings cover only these hand-in labels. */
      readonly ledger?: { readonly pending: string; readonly done: string };
      readonly groupTitles: {
        readonly acting: string;
        readonly pending: string;
        readonly done: string;
      };
      /** The seat the room is waiting on (DrawGuess's drawer); null when every seat acts at once. */
      readonly actingSeat: number | null;
    }
  | { readonly kind: 'teams'; readonly teams: readonly RoomStageRosterTeam[] };

/** One team of a sectioned roster, in display order. */
export interface RoomStageRosterTeam {
  readonly key: string;
  readonly title: string;
  /** The team colour of its section title (`--color-team-a-*` / `--color-team-b-*`). */
  readonly tone: TeamTone;
  readonly seats: readonly number[];
}

/** A titled run of roster rows, in display order. */
export interface RoomStageRosterSection {
  readonly key: string;
  readonly title: string;
  readonly tone: TeamTone | null;
  readonly entries: readonly RoomStageRosterEntry[];
}

export type RoomStageRosterGroup = 'acting' | 'pending' | 'done';

export interface RoomStageRosterEntry {
  readonly seat: number;
  readonly displayName: string;
  readonly isBot: boolean;
  readonly isSelf: boolean;
  readonly group: RoomStageRosterGroup;
  /** Null on the acting row: its group heading already names what the seat is doing. */
  readonly status: RoomStageRosterStatus | null;
}

export type RoomStageRosterStatusTone = RoomSeatStatusBadge['tone'];

export interface RoomStageRosterStatus {
  readonly label: string;
  readonly tone: RoomStageRosterStatusTone;
}

export interface RoomStageRosterGroups {
  readonly acting: readonly RoomStageRosterEntry[];
  readonly pending: readonly RoomStageRosterEntry[];
  readonly done: readonly RoomStageRosterEntry[];
}

/**
 * Groups the occupied seats for the roster: the acting seat first, a seat whose status badge has
 * the success tone is done, every other seat is pending. The acting row has no status (its group
 * heading says it); every other row's status text is the seat's badge label, or `pendingLabel` for
 * a seat without a badge. Seat order is kept inside each group.
 */
export function groupRoomStageRoster(
  source: RoomSeatDataSource,
  input: { readonly actingSeat: number | null; readonly pendingLabel: string },
): RoomStageRosterGroups {
  const acting: RoomStageRosterEntry[] = [];
  const pending: RoomStageRosterEntry[] = [];
  const done: RoomStageRosterEntry[] = [];
  for (let index = 0; index < source.count; index += 1) {
    const seat = source.getSeat(index);
    if (seat.player === null) continue;
    const badge = seat.statusBadge;
    const group: RoomStageRosterGroup =
      seat.seat === input.actingSeat ? 'acting' : badge?.tone === 'success' ? 'done' : 'pending';
    const entry: RoomStageRosterEntry = {
      seat: seat.seat,
      displayName: seat.player.displayName,
      isBot: seat.player.occupant.kind === 'bot',
      isSelf: seat.isSelf,
      group,
      status:
        group === 'acting'
          ? null
          : { label: badge?.label ?? input.pendingLabel, tone: badge?.tone ?? 'muted' },
    };
    (group === 'acting' ? acting : group === 'done' ? done : pending).push(entry);
  }
  if (input.actingSeat !== null && acting.length === 0) {
    throw new Error(`Stage roster acting seat ${input.actingSeat} is not occupied`);
  }
  return { acting, pending, done };
}

const ROSTER_GROUP_ORDER: readonly RoomStageRosterGroup[] = ['acting', 'pending', 'done'];

/**
 * Sections for the roster sheet; every entry keeps its per-seat progress group
 * (`groupRoomStageRoster`). `progress` yields the non-empty acting, pending and done groups;
 * `teams` yields one section per team in seat order and fails fast on a seat in no team or in two.
 */
export function sectionRoomStageRoster(
  source: RoomSeatDataSource,
  roster: { readonly sections: RoomStageRosterSections; readonly pendingLabel: string },
): readonly RoomStageRosterSection[] {
  const { sections, pendingLabel } = roster;
  if (sections.kind === 'progress') {
    const groups = groupRoomStageRoster(source, { actingSeat: sections.actingSeat, pendingLabel });
    return ROSTER_GROUP_ORDER.filter((group) => groups[group].length > 0).map((group) => ({
      key: group,
      title: sections.groupTitles[group],
      tone: null,
      entries: groups[group],
    }));
  }
  const groups = groupRoomStageRoster(source, { actingSeat: null, pendingLabel });
  const entries = [...groups.pending, ...groups.done].toSorted((a, b) => a.seat - b.seat);
  for (const entry of entries) {
    const teamCount = sections.teams.filter((team) => team.seats.includes(entry.seat)).length;
    if (teamCount !== 1) {
      throw new Error(`[FAIL-FAST] Stage roster seat ${entry.seat} is in ${teamCount} teams`);
    }
  }
  return sections.teams.map((team) => ({
    key: team.key,
    title: team.title,
    tone: team.tone,
    entries: entries.filter((entry) => team.seats.includes(entry.seat)),
  }));
}

/** Occupied seats and how many of them are done, for the games' roster chip text. */
export function countRoomStageRoster(groups: RoomStageRosterGroups): {
  readonly done: number;
  readonly total: number;
} {
  return {
    done: groups.done.length,
    total: groups.acting.length + groups.pending.length + groups.done.length,
  };
}

/**
 * Stage content renders no bottom panel and no host task card: everything the step says lives in
 * the information bar and the game's own dock, and host management opens from the header. A shell
 * model that still carries bottom content, narration or a host task is an adapter bug.
 */
export function assertRoomStageShellModel(
  model: Pick<
    RoomShellModel,
    'gameType' | 'phase' | 'playerActions' | 'isAudioPlaying' | 'hostManagement'
  >,
): void {
  const where = `${model.gameType} room phase "${model.phase}"`;
  if (!isRoomPlayerActionModelEmpty(model.playerActions)) {
    throw new Error(`${where}: stage content cannot carry bottom actions, messages or progress`);
  }
  if (model.isAudioPlaying) {
    throw new Error(`${where}: stage content cannot play narration audio`);
  }
  if (model.hostManagement !== null && model.hostManagement.task !== null) {
    throw new Error(`${where}: stage content cannot carry a host task card`);
  }
}
