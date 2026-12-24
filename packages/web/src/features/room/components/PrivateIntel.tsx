import './PrivateIntel.css';

import type { StepRecognition, StepVerdict } from '@game-judge/game-engine/platform/steps';

import { ActionArt } from '@/components/ActionArt';
import { Avatar } from '@/components/avatar/Avatar';
import { SeatDot } from '@/components/SeatDot';
import { getRoomOccupantAvatarSeed } from '@/features/room/model/RoomOccupant';
import type { RoomSeatDataSource, RoomSeatPlayer } from '@/features/room/model/RoomSeatDataSource';
import { TESTIDS } from '@/testids';

/** Resolve only the public occupant of an explicitly disclosed seat. */
export function intelPlayer(seats: RoomSeatDataSource, seat: number): RoomSeatPlayer {
  const { player } = seats.getSeat(seat);
  if (!player) throw new Error(`[FAIL-FAST] Missing public player at disclosed seat ${seat}`);
  return player;
}

function Face({ player }: { readonly player: RoomSeatPlayer }) {
  return (
    <span className="intel-face" aria-hidden>
      {player.occupant.kind === 'bot' ? (
        <ActionArt name="robot" />
      ) : (
        <Avatar
          userId={getRoomOccupantAvatarSeed(player.occupant)}
          avatarUrl={player.avatarUrl ?? null}
          size="fill"
        />
      )}
    </span>
  );
}

/** A public portrait with a numbered seal. No hidden role or alignment is used. */
export function IntelSubject({
  seat,
  player,
  recognized = false,
}: {
  readonly seat: number;
  readonly player: RoomSeatPlayer;
  readonly recognized?: boolean;
}) {
  return (
    <span className="intel-subject">
      <span className="intel-medallion">
        <Face player={player} />
        <span className="intel-seat">
          <SeatDot
            seat={seat}
            size="sm"
            testId={recognized ? TESTIDS.recognitionSeat : undefined}
          />
        </span>
      </span>
      <bdi>{player.occupant.kind === 'bot' ? '机器人' : player.displayName}</bdi>
    </span>
  );
}

/** The same portrait treatment for all candidates, including an ambiguous pair. */
export function RecognitionList({
  recognition,
  seats,
  uncertainPair,
}: {
  readonly recognition: StepRecognition;
  readonly seats: RoomSeatDataSource;
  readonly uncertainPair?: boolean;
}) {
  return (
    <>
      <p className="intel-notice">{recognition.notice}</p>
      {recognition.people.length > 0 && (
        <ul
          className="intel-list"
          role="list"
          data-pair={(uncertainPair && recognition.people.length === 2) || undefined}
        >
          {recognition.people.map(({ seat, identity }) => (
            <li key={seat}>
              <IntelSubject seat={seat} player={intelPlayer(seats, seat)} recognized />
              {identity && <strong className="ink-focus">{identity}</strong>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** A check names the requested seat, not the hidden destination after a swap. */
export function IntelVerdict({
  verdict,
  player,
  subjectLabel,
  link = '是',
  punctuation,
  testId,
}: {
  readonly verdict: StepVerdict;
  readonly player: RoomSeatPlayer;
  readonly subjectLabel?: string;
  readonly link?: string;
  readonly punctuation?: string;
  readonly testId?: string;
}) {
  const { seat, label, tone } = verdict;
  return (
    <div className="intel-verdict" data-testid={testId}>
      <span className="intel-subject">
        <Face player={player} />
        <bdi>{subjectLabel ?? `${seat + 1}号`}</bdi>
      </span>
      <span className="intel-arrow">
        <ActionArt name="arrow" />
        <span className="visually-hidden">{link}</span>
      </span>
      <strong className="intel-outcome" data-tone={tone}>
        {label}
      </strong>
      {punctuation && <span className="visually-hidden">{punctuation}</span>}
    </div>
  );
}

/** A read-only ability check: never a press target or a cause-of-death hint. */
export function AbilityStatus({
  available,
  text,
}: {
  readonly available: boolean;
  readonly text: string;
}) {
  return (
    <div className="intel-ability">
      <span className="intel-weapon" data-blocked={!available}>
        <ActionArt name="weapon" />
        {!available && <ActionArt name="ban" />}
      </span>
      <strong data-tone={available ? 'positive' : 'negative'}>
        {available && <ActionArt name="check" />}
        {text}
      </strong>
    </div>
  );
}
