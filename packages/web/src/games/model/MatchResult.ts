import type { MatchHistory } from '@game-judge/game-engine/platform/engine';

type Seat = Omit<MatchHistory['players'][number], 'userId'>;

/** The same recorded facts appear on the target's row and in the full roster. */
export interface MatchResult {
  readonly role?: (id: string) => string;
  readonly teams?: Readonly<Record<string, string>>;
  readonly metrics?: Readonly<Record<string, string>>;
  readonly showScore?: true;
  readonly showOutcome?: true;
}

export function describeMatchResult(result: MatchResult, player: Seat): string {
  const parts: string[] = [];
  if (result.role && player.role !== null) parts.push(result.role(player.role));
  if (result.teams && player.team !== null) {
    const team = result.teams[player.team];
    if (typeof team !== 'string') throw new Error('Unknown match team');
    if (!parts.includes(team)) parts.push(team);
  }
  if (result.showOutcome && player.outcome !== null) {
    parts.push({ win: '胜利', loss: '失败', draw: '平局' }[player.outcome]);
  }
  if (result.showScore && player.score !== null) parts.push(`${player.score} 分`);
  for (const [key, template] of Object.entries(result.metrics ?? {})) {
    const value = player.details?.[key];
    if (value !== undefined) parts.push(template.replace('{}', String(value)));
  }
  return parts.join(' · ');
}

export function describeTeamResult(result: MatchResult, players: readonly Seat[]): string | null {
  if (!result.showOutcome || !result.teams) return null;
  if (players.some((player) => player.outcome === 'draw')) return '平局';
  const team = players.find((player) => player.outcome === 'win')?.team;
  if (!team) return null;
  const name = result.teams[team];
  if (typeof name !== 'string') throw new Error('Unknown winning team');
  return `${name}获胜`;
}
