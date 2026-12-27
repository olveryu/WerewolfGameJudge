/** The ended screen's score: per team the interception and miscommunication meters, and the tiebreak. */

import { DECRYPTO_TEAMS, type DecryptoGame } from '@game-judge/game-engine/games/decrypto/public';

import { JournalFlag } from '@/features/room/components/JournalFlag';

import { DECRYPTO_TEAM_NAMES, DECRYPTO_TEAM_TONES } from '../model/decryptoTask';
import { DecryptoMeter, decryptoTeamCountsLabel } from './DecryptoHudTeams';

const TIEBREAK_WORDS = 4;

export function DecryptoScoreTable({ game }: { readonly game: DecryptoGame }) {
  return (
    <ul role="list" className="decrypto-score-table" aria-label="比分">
      {DECRYPTO_TEAMS.map((team) => {
        const judgement = game.tiebreakJudgements[team];
        const tiebreak =
          judgement === null
            ? null
            : `加赛猜对 ${judgement.filter(Boolean).length}/${TIEBREAK_WORDS}`;
        return (
          <li key={team} className="decrypto-score-column" data-team={team}>
            <span className="visually-hidden">
              {decryptoTeamCountsLabel(game, team, null)}
              {tiebreak === null ? '' : `，${tiebreak}`}
            </span>
            <span className="decrypto-score-team" aria-hidden>
              <JournalFlag tone={DECRYPTO_TEAM_TONES[team]} />
              {DECRYPTO_TEAM_NAMES[team]}
            </span>
            <span className="decrypto-score-meters">
              <DecryptoMeter kind="intercept" count={game.interceptions[team]} />
              <DecryptoMeter kind="miscommunication" count={game.miscommunications[team]} />
            </span>
            {tiebreak !== null && (
              <span className="decrypto-score-tiebreak" aria-hidden>
                {tiebreak}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
