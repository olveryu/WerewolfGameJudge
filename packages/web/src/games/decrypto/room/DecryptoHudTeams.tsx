/**
 * The HUD's team counts (the stage `context` slot): per team a one-character name and the
 * interception and miscommunication meters. The viewer's team is outlined, not labelled.
 */

import {
  DECRYPTO_MARK_LIMIT,
  DECRYPTO_TEAMS,
  type DecryptoGame,
  type DecryptoTeam,
} from '@game-judge/game-engine/games/decrypto/public';

import { DECRYPTO_TEAM_NAMES } from '../model/decryptoTask';

const SHORT_TEAM_NAMES = { blue: '蓝', purple: '紫' } as const satisfies Record<
  DecryptoTeam,
  string
>;

const METER_NAMES = { intercept: '拦', miscommunication: '误' } as const;

/** 「拦 ▢▢」: the name and DECRYPTO_MARK_LIMIT squares, `count` of them scored. */
export function DecryptoMeter({
  kind,
  count,
}: {
  readonly kind: 'intercept' | 'miscommunication';
  readonly count: number;
}) {
  if (count < 0 || count > DECRYPTO_MARK_LIMIT)
    throw new Error(`[FAIL-FAST] Decrypto ${kind} count ${count} outside 0–${DECRYPTO_MARK_LIMIT}`);
  return (
    <span className="decrypto-meter" data-kind={kind} aria-hidden>
      <span className="decrypto-meter-name">{METER_NAMES[kind]}</span>
      {Array.from({ length: DECRYPTO_MARK_LIMIT }, (_, index) => (
        <span className="decrypto-meter-cell" key={index} data-on={index < count || undefined} />
      ))}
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
            {SHORT_TEAM_NAMES[team]}
          </span>
          <DecryptoMeter kind="intercept" count={game.interceptions[team]} />
          <DecryptoMeter kind="miscommunication" count={game.miscommunications[team]} />
        </span>
      ))}
    </span>
  );
}
