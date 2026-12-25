import type { MatchHistory } from '@game-judge/game-engine/platform/engine';

import type { RolePortraitImage } from '@/components/RolePortrait';

export type MatchSeat = Omit<MatchHistory['players'][number], 'userId'>;
export type MatchOutcome = NonNullable<MatchSeat['outcome']>;

/**
 * The colour a side is drawn in: a werewolf camp, a side of a two-camp game (`good`, `evil`) or a
 * team of a two-team game (`teamA`, `teamB`). An outcome never takes a side's colour.
 */
export type MatchTeamTone =
  'wolf' | 'god' | 'villager' | 'third' | 'good' | 'evil' | 'teamA' | 'teamB';

export interface MatchTeam {
  readonly label: string;
  readonly tone: MatchTeamTone;
}

/**
 * Game-owned labels of the recorded facts; the same facts head the target's card and fill the
 * roster. Teams are declared in the order their blocks are listed; metrics in the order they are
 * read, the first one heading a card whose seat has no role, outcome or score.
 */
export interface MatchResult {
  readonly role?: (id: string) => string;
  /** The role's portrait, for a game whose roles have art: a history card's anchor. */
  readonly portrait?: (id: string) => RolePortraitImage;
  /** Its portraits are whole pictures, not cut-out figures: a history card shows one edge to edge. */
  readonly portraitIsPicture?: true;
  readonly teams?: Readonly<Record<string, MatchTeam>>;
  readonly metrics?: Readonly<Record<string, string>>;
  readonly showScore?: true;
  readonly showOutcome?: true;
}

/** What one seat shows: its headline, its side, its outcome and the facts read after them. */
export interface MatchSeatPresentation {
  /** The role's art; `null` for a game without role art (the card shows the game's cover). */
  readonly portrait: RolePortraitImage | null;
  readonly headline: string;
  readonly team: MatchTeam | null;
  readonly outcome: MatchOutcome | null;
  readonly facts: readonly string[];
}

const OUTCOME_LABEL: Readonly<Record<MatchOutcome, string>> = {
  win: '胜利',
  loss: '失败',
  draw: '平局',
};

/** The one-character mark of an outcome: the stamp and the recent strip. */
export const OUTCOME_MARK: Readonly<Record<MatchOutcome, string>> = {
  win: '胜',
  loss: '负',
  draw: '平',
};

function teamOf(result: MatchResult, id: string | null): MatchTeam | null {
  if (result.teams === undefined || id === null) return null;
  const team = result.teams[id];
  if (team === undefined) throw new Error(`[FAIL-FAST] Unknown match team: ${id}`);
  return team;
}

/**
 * The headline is the first recorded of role, outcome, score and the first metric; every other
 * score or metric follows it as a fact. A seat with none of them is a broken record.
 */
export function presentMatchSeat(result: MatchResult, seat: MatchSeat): MatchSeatPresentation {
  const roleName = result.role !== undefined && seat.role !== null ? result.role(seat.role) : null;
  const outcome = result.showOutcome ? seat.outcome : null;
  const score = result.showScore && seat.score !== null ? `${seat.score} 分` : null;
  const metrics = Object.entries(result.metrics ?? {}).flatMap(([key, template]) => {
    const value = seat.details?.[key];
    return value === undefined ? [] : [template.replace('{}', String(value))];
  });
  const facts = score === null ? metrics : [score, ...metrics];
  const lead = roleName ?? (outcome === null ? null : OUTCOME_LABEL[outcome]);
  // With no role or outcome, the first fact is the headline and leaves the facts.
  const headline = lead ?? facts[0];
  if (headline === undefined) {
    throw new Error('[FAIL-FAST] A recorded seat has no role, outcome, score or metric to show');
  }
  return {
    portrait:
      result.portrait !== undefined && seat.role !== null ? result.portrait(seat.role) : null,
    headline,
    team: teamOf(result, seat.team),
    outcome,
    facts: lead === null ? facts.slice(1) : facts,
  };
}

/** The whole table's result: the side that won, a draw, or nothing the game records. */
export type MatchTableResult =
  | { readonly kind: 'won'; readonly teamId: string; readonly team: MatchTeam }
  | { readonly kind: 'draw' };

export function presentTableResult(
  result: MatchResult,
  players: readonly MatchSeat[],
): MatchTableResult | null {
  if (!result.showOutcome || result.teams === undefined) return null;
  if (players.some((player) => player.outcome === 'draw')) return { kind: 'draw' };
  const teamId = players.find((player) => player.outcome === 'win')?.team;
  if (teamId === undefined) return null;
  if (teamId === null) throw new Error('[FAIL-FAST] A winning seat of a team game has no team');
  const team = result.teams[teamId];
  if (team === undefined) throw new Error(`[FAIL-FAST] Unknown match team: ${teamId}`);
  return { kind: 'won', teamId, team };
}

export interface MatchTeamBlock {
  readonly teamId: string;
  readonly team: MatchTeam;
  readonly won: boolean;
  readonly players: readonly MatchSeat[];
}

/**
 * The roster grouped by side: the winners' block first, then the declared order; seats in seat
 * order. `null` when the game records no sides (one block of everyone, no head).
 */
export function groupMatchTeams<TSeat extends MatchSeat>(
  result: MatchResult,
  players: readonly TSeat[],
  table: MatchTableResult | null,
): readonly (MatchTeamBlock & { readonly players: readonly TSeat[] })[] | null {
  if (result.teams === undefined) return null;
  const seated = [...players].sort((a, b) => a.seat - b.seat);
  for (const player of seated) teamOf(result, player.team);
  const unteamed = seated.find((player) => player.team === null);
  if (unteamed !== undefined) {
    throw new Error(`[FAIL-FAST] Seat ${unteamed.seat} of a team game has no team`);
  }
  const winner = table?.kind === 'won' ? table.teamId : null;
  return Object.entries(result.teams)
    .map(([teamId, team]) => ({
      teamId,
      team,
      won: teamId === winner,
      players: seated.filter((player) => player.team === teamId),
    }))
    .filter((block) => block.players.length > 0)
    .sort((a, b) => Number(b.won) - Number(a.won));
}
