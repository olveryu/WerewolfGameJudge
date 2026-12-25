/**
 * Public team progress. The full list of players lives in the HUD's roster.
 */

import { DECRYPTO_TEAMS, type DecryptoView } from '@game-judge/game-engine/games/decrypto/public';

import { JournalFlag } from '@/features/room/components/JournalFlag';
import { PublicSeatFace } from '@/features/room/components/PublicSeatFace';

import { decryptoPortrait } from '../model/decryptoPortrait';
import { DECRYPTO_TEAM_NAMES, DECRYPTO_TEAM_TONES } from '../model/decryptoTask';
import { type DecryptoPlayingView, decryptoTeamStatus } from './decryptoPlayingView';

export function DecryptoFace({
  roster,
  seat,
}: {
  readonly roster: DecryptoView['roster'];
  readonly seat: number;
}) {
  return (
    <span className="decrypto-face" aria-hidden>
      <PublicSeatFace player={decryptoPortrait(roster, seat)} />
    </span>
  );
}

export function DecryptoStatusStrip({
  view,
  roster,
}: {
  readonly view: DecryptoPlayingView;
  readonly roster: DecryptoView['roster'];
}) {
  return (
    <ul role="list" className="decrypto-status-strip" aria-label="两队进度">
      {DECRYPTO_TEAMS.map((team) => {
        const seat = view.encryptors[team];
        const status = decryptoTeamStatus(view, team);
        if (status === null)
          throw new Error(`[FAIL-FAST] Decrypto team status asked in step ${view.game.step}`);
        return (
          <li key={team} data-team={team}>
            <span className="decrypto-status-team">
              <JournalFlag tone={DECRYPTO_TEAM_TONES[team]} />
              {DECRYPTO_TEAM_NAMES[team]}
            </span>
            {view.game.step !== 'tiebreakSubmit' && (
              <span className="decrypto-status-writer">
                <DecryptoFace roster={roster} seat={seat} />
                {seat + 1} 号出题人
              </span>
            )}
            <span className="decrypto-team-status">{status}</span>
          </li>
        );
      })}
    </ul>
  );
}
