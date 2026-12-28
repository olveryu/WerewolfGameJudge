/**
 * The table's players in seat order. Progress is public; an identity shows only where the seat
 * acted for may see it, and its own stays a question mark until it has guessed it.
 */

import type {
  ForeheadBoard,
  ForeheadBoardSeat,
} from '@game-judge/game-engine/games/forehead/public';
import { getForeheadCard } from '@game-judge/game-engine/games/forehead/public';
import { useState } from 'react';

import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { InfoSheet } from '@/components/InfoSheet';
import { InkIcon } from '@/components/InkIcon';
import { ForeheadCardArt, ForeheadPenalty } from '@/games/forehead/components/ForeheadCardArt';
import { TESTIDS } from '@/testids';

import {
  describeForeheadProgress,
  type ForeheadCardPanel,
  type ForeheadStageModel,
} from './foreheadStageModel';

/** What a row says about who the seat is. */
type SeatIdentity =
  | { readonly kind: 'shown'; readonly cardId: string }
  /** A card this viewer must not know yet: a question mark in its place. */
  | { readonly kind: 'hidden' }
  /** A viewer without cards: the row is progress only. */
  | { readonly kind: 'none' };

function PlayerItem({
  board,
  entry,
  identity,
  tag = null,
}: {
  readonly board: ForeheadBoard;
  readonly entry: ForeheadBoardSeat;
  readonly identity: SeatIdentity;
  /** Marks the seat the list is read from (「你」). */
  readonly tag?: string | null;
}) {
  const isActing = entry.status === 'active' && entry.seat === board.currentSeat;
  return (
    <li
      className="forehead-player"
      data-acting={isActing || undefined}
      data-out={entry.status === 'exited' || undefined}
      data-testid={TESTIDS.foreheadPlayer(entry.seat)}
    >
      {identity.kind === 'shown' && (
        <span className="forehead-player-picture">
          <ForeheadCardArt cardId={identity.cardId} />
        </span>
      )}
      {identity.kind === 'hidden' && (
        <span className="forehead-player-picture" data-hidden aria-hidden="true">
          <InkIcon name="question" />
        </span>
      )}
      <span className="forehead-player-copy">
        <span className="forehead-player-who">
          <span className="forehead-player-seat">{`${entry.seat + 1} 号`}</span>
          <span className="forehead-player-name">{entry.displayName}</span>
          {tag !== null && (
            <Badge tone="muted" size="xs">
              {tag}
            </Badge>
          )}
        </span>
        {identity.kind === 'shown' && (
          <strong className="forehead-player-word" data-testid={TESTIDS.foreheadIdentity}>
            {getForeheadCard(identity.cardId).name}
          </strong>
        )}
        {identity.kind === 'hidden' && (
          <strong className="forehead-player-word">
            <span aria-hidden="true">？？？</span>
            <span className="visually-hidden">身份保密</span>
          </strong>
        )}
        <span className="forehead-player-progress">
          <ForeheadPenalty count={entry.penalty} />
          <span>{describeForeheadProgress(board, entry)}</span>
          {/* Only a seat still guessing is still ruling cards out. */}
          {entry.status === 'active' && <span>{`已排除 ${entry.ruledOutCount} 张`}</span>}
        </span>
      </span>
    </li>
  );
}

/** The card of `seat` as `panel` may see it: everyone else's, and its own once it has solved. */
function resolveIdentity(panel: ForeheadCardPanel, seat: number): SeatIdentity {
  if (panel.kind === 'solved' && panel.seat === seat) {
    return { kind: 'shown', cardId: panel.cardId };
  }
  const other = panel.others.find((entry) => entry.seat === seat);
  return other === undefined ? { kind: 'hidden' } : { kind: 'shown', cardId: other.cardId };
}

/** 「看身份」: the key and the sheet it opens, with every seat of the table in it. */
export function ForeheadIdentitiesKey({
  stage,
  panel,
}: {
  readonly stage: ForeheadStageModel;
  readonly panel: ForeheadCardPanel;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const { board, isControlled } = stage;
  return (
    <>
      <Button
        variant="secondary"
        aria-haspopup="dialog"
        onClick={() => setIsOpen(true)}
        data-testid={TESTIDS.foreheadShowIdentities}
      >
        看身份
      </Button>
      <InfoSheet
        open={isOpen}
        title="所有人的身份"
        header={{
          description: panel.kind === 'solved' ? null : '自己的身份要靠问出来，所以这里是问号',
          closeLabel: '关闭身份列表',
        }}
        onClose={() => setIsOpen(false)}
        testId={TESTIDS.foreheadIdentitiesSheet}
      >
        <div className="forehead-identities">
          <ul className="forehead-players" role="list">
            {board.seats.map((entry) => (
              <PlayerItem
                key={entry.seat}
                board={board}
                entry={entry}
                identity={resolveIdentity(panel, entry.seat)}
                tag={entry.seat !== panel.seat ? null : isControlled ? '代控' : '你'}
              />
            ))}
          </ul>
        </div>
      </InfoSheet>
    </>
  );
}

/** Public progress of the whole table, for a viewer without a seat in this game. */
export function ForeheadPublicTable({ board }: { readonly board: ForeheadBoard }) {
  return (
    <ul className="forehead-players" role="list" aria-label="本局进度">
      {board.seats.map((entry) => (
        <PlayerItem key={entry.seat} board={board} entry={entry} identity={{ kind: 'none' }} />
      ))}
    </ul>
  );
}
