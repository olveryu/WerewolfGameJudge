/**
 * The waiting screens' team status: one line per team for players (the status strip), and a card
 * per team for spectators (members, the encryptor marked, the same status line).
 */

import {
  DECRYPTO_TEAMS,
  type DecryptoSeatView,
  type DecryptoTeam,
} from '@game-judge/game-engine/games/decrypto/public';

import IconCheckmarkCircle from '~icons/ion/checkmark-circle';
import IconCreateOutline from '~icons/ion/create-outline';

import { DECRYPTO_TEAM_NAMES, isDecryptoGuessDone } from '../model/decryptoTask';
import type { DecryptoPlayingView } from './decryptoPlayingView';

export interface DecryptoTeamStatus {
  readonly text: string;
  readonly done: boolean;
}

/** What one team is doing in the step everyone is waiting on. */
function decryptoTeamStatus(view: DecryptoPlayingView, team: DecryptoTeam): DecryptoTeamStatus {
  const { game, submissions } = view;
  const submitted = submissions[team];
  switch (game.step) {
    case 'encrypt':
      return submitted.clues ? { text: '线索已交', done: true } : { text: '写线索中', done: false };
    case 'guess':
      if (isDecryptoGuessDone(submissions, team, game.round)) return { text: '已交', done: true };
      return { text: submitted.decode ? '拦截中' : '解码中', done: false };
    case 'tiebreakSubmit':
      return submitted.tiebreak ? { text: '已交', done: true } : { text: '写答案中', done: false };
    case 'reveal':
    case 'continue':
    case 'tiebreakJudge':
      throw new Error(
        `[FAIL-FAST] Decrypto team status asked in step ${game.step} (round ${game.round})`,
      );
  }
}

function StatusLine({ status }: { readonly status: DecryptoTeamStatus }) {
  return (
    <span className="decrypto-team-status" data-done={status.done || undefined}>
      {status.done ? (
        <IconCheckmarkCircle className="decrypto-team-status-mark" aria-hidden />
      ) : (
        <span className="decrypto-team-status-mark" aria-hidden />
      )}
      {status.text}
    </span>
  );
}

/** One line per team: name, then what it is doing. */
export function DecryptoStatusStrip({ view }: { readonly view: DecryptoPlayingView }) {
  return (
    <ul role="list" className="decrypto-status-strip" aria-label="两队进度">
      {DECRYPTO_TEAMS.map((team) => (
        <li key={team} data-team={team}>
          <span className="decrypto-status-team">{DECRYPTO_TEAM_NAMES[team]}</span>
          <StatusLine status={decryptoTeamStatus(view, team)} />
        </li>
      ))}
    </ul>
  );
}

/** A spectator's card of one team: members (the encryptor marked) and the status line. */
export function DecryptoTeamCard({
  view,
  team,
  seats,
}: {
  readonly view: DecryptoPlayingView;
  readonly team: DecryptoTeam;
  /** The room's seated players (`viewModel.seats`, the roster's source). */
  readonly seats: readonly DecryptoSeatView[];
}) {
  const { game, encryptors } = view;
  const members = Object.entries(game.assignments)
    .filter(([, assigned]) => assigned === team)
    .map(([seatKey]) => {
      const seat = Number(seatKey);
      const player = seats.find((candidate) => candidate.seat === seat);
      if (player === undefined)
        throw new Error(`[FAIL-FAST] Decrypto ${team} seat ${seat} has no seated player`);
      return player;
    })
    .toSorted((left, right) => left.seat - right.seat);
  return (
    <article className="decrypto-team-card" data-team={team} aria-label={DECRYPTO_TEAM_NAMES[team]}>
      <span className="decrypto-team-card-name" aria-hidden>
        {DECRYPTO_TEAM_NAMES[team]}
      </span>
      <ul role="list" className="decrypto-team-card-members">
        {members.map((member) => {
          const isEncryptor = encryptors[team] === member.seat;
          return (
            <li
              key={member.seat}
              data-encryptor={isEncryptor || undefined}
              aria-label={`${member.seat + 1} 号 ${member.displayName}${isEncryptor ? '，出题人' : ''}`}
            >
              <span className="decrypto-team-card-seat" aria-hidden>
                {member.seat + 1}
              </span>
              <span className="decrypto-team-card-member" aria-hidden>
                {member.displayName}
              </span>
              {isEncryptor && <IconCreateOutline aria-hidden />}
            </li>
          );
        })}
      </ul>
      <StatusLine status={decryptoTeamStatus(view, team)} />
    </article>
  );
}
