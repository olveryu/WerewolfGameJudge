/**
 * Compact scores for both teams. The spoken labels include the limit and viewer's team.
 */

import {
  DECRYPTO_MARK_LIMIT,
  DECRYPTO_TEAMS,
  type DecryptoGame,
  type DecryptoTeam,
} from '@game-judge/game-engine/games/decrypto/public';

import { JournalFlag } from '@/features/room/components/JournalFlag';

import { DECRYPTO_TEAM_NAMES, DECRYPTO_TEAM_TONES } from '../model/decryptoTask';

export function DecryptoMeter({
  kind,
  count,
  compact = false,
}: {
  readonly kind: 'intercept' | 'miscommunication';
  readonly count: number;
  readonly compact?: boolean;
}) {
  if (count < 0 || count > DECRYPTO_MARK_LIMIT)
    throw new Error(`[FAIL-FAST] Decrypto ${kind} count ${count} outside 0–${DECRYPTO_MARK_LIMIT}`);
  return (
    <span className="decrypto-meter" data-kind={kind} aria-hidden>
      {kind === 'intercept' ? (compact ? '拦' : '拦截 ') : compact ? '误' : '误解 '}
      {count}
    </span>
  );
}

/** What the team counts read: each team's interceptions and miscommunications. */
export type DecryptoTeamCounts = Pick<DecryptoGame, 'interceptions' | 'miscommunications'>;

/** 「蓝队（我方），拦截 1/2，误解 0/2」 */
export function decryptoTeamCountsLabel(
  game: DecryptoTeamCounts,
  team: DecryptoTeam,
  myTeam: DecryptoTeam | null,
): string {
  return (
    `${DECRYPTO_TEAM_NAMES[team]}${team === myTeam ? '（我方）' : ''}，` +
    `拦截 ${game.interceptions[team]}/${DECRYPTO_MARK_LIMIT}，` +
    `误解 ${game.miscommunications[team]}/${DECRYPTO_MARK_LIMIT}`
  );
}

export function DecryptoHudTeams({
  game,
  myTeam,
}: {
  readonly game: DecryptoTeamCounts;
  readonly myTeam: DecryptoTeam | null;
}) {
  return (
    <span className="decrypto-hud-teams">
      {DECRYPTO_TEAMS.map((team) => (
        <span
          key={team}
          className="decrypto-hud-team"
          data-team={team}
          data-mine={team === myTeam || undefined}
          role="group"
          aria-label={decryptoTeamCountsLabel(game, team, myTeam)}
        >
          <span className="decrypto-hud-team-name" aria-hidden>
            <JournalFlag tone={DECRYPTO_TEAM_TONES[team]} />
            {DECRYPTO_TEAM_NAMES[team]}
          </span>
          <DecryptoMeter compact kind="intercept" count={game.interceptions[team]} />
          <DecryptoMeter compact kind="miscommunication" count={game.miscommunications[team]} />
        </span>
      ))}
    </span>
  );
}
