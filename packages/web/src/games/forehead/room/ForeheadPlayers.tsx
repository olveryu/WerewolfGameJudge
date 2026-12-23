/** The other participants in seat order: identities where the viewer may see them, progress always. */

import {
  type ForeheadBoard,
  type ForeheadBoardSeat,
  type ForeheadIdentity,
  getForeheadCard,
} from '@game-judge/game-engine/games/forehead/public';

import { ForeheadCardArt, ForeheadPenalty } from '@/games/forehead/components/ForeheadCardArt';
import { TESTIDS } from '@/testids';

import { describeForeheadProgress, getForeheadBoardSeat } from './foreheadStageModel';

function PlayerItem({
  board,
  entry,
  cardId,
}: {
  readonly board: ForeheadBoard;
  readonly entry: ForeheadBoardSeat;
  /** Null when the viewer may not see identities (watching, removed). */
  readonly cardId: string | null;
}) {
  const isActing = entry.status === 'active' && entry.seat === board.currentSeat;
  return (
    <li
      className="forehead-player"
      data-acting={isActing || undefined}
      data-out={entry.status === 'exited' || undefined}
      data-testid={TESTIDS.foreheadPlayer(entry.seat)}
    >
      {cardId !== null && (
        <span className="forehead-player-picture">
          <ForeheadCardArt cardId={cardId} />
        </span>
      )}
      <span className="forehead-player-copy">
        <span className="forehead-player-who">
          <span className="forehead-player-seat">{`${entry.seat + 1} 号`}</span>
          <span className="forehead-player-name">{entry.displayName}</span>
        </span>
        {cardId !== null && (
          <strong className="forehead-player-word" data-testid={TESTIDS.foreheadIdentity}>
            {getForeheadCard(cardId).name}
          </strong>
        )}
        <span className="forehead-player-progress">
          <ForeheadPenalty count={entry.penalty} />
          <span>{describeForeheadProgress(board, entry)}</span>
        </span>
      </span>
    </li>
  );
}

/** Everyone else's identity, as this seat is allowed to see it. */
export function ForeheadIdentities({
  board,
  others,
}: {
  readonly board: ForeheadBoard;
  readonly others: readonly ForeheadIdentity[];
}) {
  return (
    <ul className="forehead-players" role="list">
      {others.map(({ seat, cardId }) => (
        <PlayerItem
          key={seat}
          board={board}
          entry={getForeheadBoardSeat(board, seat)}
          cardId={cardId}
        />
      ))}
    </ul>
  );
}

/** Public progress of the whole table, for a viewer without a seat in this game. */
export function ForeheadPublicTable({ board }: { readonly board: ForeheadBoard }) {
  return (
    <ul className="forehead-players" role="list" aria-label="本局进度">
      {board.seats.map((entry) => (
        <PlayerItem key={entry.seat} board={board} entry={entry} cardId={null} />
      ))}
    </ul>
  );
}
