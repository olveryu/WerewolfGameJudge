/** The ended game: the champions, every ranked seat, then the seats without a rank. */
import './ForeheadResults.css';

import type {
  ForeheadResult,
  ForeheadResultRow,
} from '@game-judge/game-engine/games/forehead/public';
import { GAME_COMPLETION_REWARDS } from '@game-judge/game-engine/product/rewards';
import { useState } from 'react';

import { ActionArt } from '@/components/ActionArt';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { NestedHeadings, PlacedHeading } from '@/components/SectionHeading';
import { GAME_PACK_REWARD_TEXT } from '@/features/gacha/packRewardCopy';
import { RoomRanking, type RoomRankingRow } from '@/features/room/components/RoomRanking';
import { RosterSheet } from '@/features/room/components/RoomStageHud';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import type { RoomRankingAvatar } from '@/features/room/model/rankingAvatar';
import { getRoomOccupantAvatarSeed } from '@/features/room/model/RoomOccupant';
import { ForeheadCardArt, ForeheadPenalty } from '@/games/forehead/components/ForeheadCardArt';
import {
  describeForeheadCost,
  type ForeheadRankedSeat,
  type ForeheadResultSeat,
  toForeheadResultModel,
} from '@/games/forehead/model/foreheadResult';
import { TESTIDS } from '@/testids';

import type { ForeheadRoomScreenState } from './hooks/useForeheadRoomState';

/** From the frozen row: a player removed after the game has no live seat to read. */
function toAvatar(row: ForeheadResultRow): RoomRankingAvatar {
  return {
    seed: getRoomOccupantAvatarSeed(
      row.userId === null ? { kind: 'bot', seat: row.seat } : { kind: 'human', userId: row.userId },
    ),
    url: row.profile?.avatarUrl ?? null,
  };
}

/** 「3 号 小林」 with the card that was on their forehead. */
function Champion({
  seat,
  isTied,
}: {
  readonly seat: ForeheadRankedSeat;
  readonly isTied: boolean;
}) {
  return (
    <li className="forehead-champion" data-testid={TESTIDS.foreheadChampion(seat.row.seat)}>
      <span className="forehead-champion-picture">
        <ForeheadCardArt cardId={seat.row.cardId} />
      </span>
      <strong className="forehead-champion-word">{seat.cardName}</strong>
      <span className="forehead-champion-name">{`${seat.row.seat + 1} 号 ${seat.displayName}`}</span>
      <span className="forehead-champion-score">
        {isTied ? '并列第 1' : '第 1'}
        <ForeheadPenalty count={seat.penalty} />
      </span>
    </li>
  );
}

function Unranked({ seat }: { readonly seat: ForeheadResultSeat }) {
  return (
    <li className="forehead-unranked-row" data-testid={TESTIDS.foreheadUnranked(seat.row.seat)}>
      <span className="forehead-unranked-picture">
        <ForeheadCardArt cardId={seat.row.cardId} />
      </span>
      <span className="forehead-unranked-copy">
        <span className="forehead-unranked-name">{`${seat.row.seat + 1} 号 ${seat.displayName}`}</span>
        <span className="forehead-unranked-cost">
          {`${seat.cardName} · ${describeForeheadCost(seat.row)}`}
        </span>
      </span>
      <Badge tone="muted" size="sm">
        {seat.unrankedReason}
      </Badge>
      <ForeheadPenalty count={seat.penalty} />
    </li>
  );
}

/** The players still seated, opened from the results: the host removes a player from there. */
function SeatedPlayers({ screen }: { readonly screen: ForeheadRoomScreenState }) {
  const [isOpen, setIsOpen] = useState(false);
  const { shellModel } = screen;
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        aria-haspopup="dialog"
        onClick={() => setIsOpen(true)}
        data-testid={TESTIDS.foreheadSeatedPlayers}
      >
        在座玩家
      </Button>
      <RosterSheet
        open={isOpen}
        roster={{
          chipLabel: '在座玩家',
          title: '在座玩家',
          sections: {
            kind: 'progress',
            groupTitles: { acting: '行动中', pending: '未上榜', done: '已猜中' },
            actingSeat: null,
          },
          pendingLabel: '在座',
          isUrgent: false,
        }}
        seats={shellModel.seats.source}
        // Nobody acts after the end, so there is nothing to take a test seat over for.
        canTakeOverBots={{ isAllowed: false, reason: null }}
        controlledSeat={screen.controlledSeat}
        onOpenProfile={screen.openSeatProfile}
        onClose={() => setIsOpen(false)}
      />
    </>
  );
}

export function ForeheadResults({
  screen,
  result,
}: {
  readonly screen: ForeheadRoomScreenState;
  readonly result: ForeheadResult;
}) {
  const { isTest, ranked, champions, unranked } = toForeheadResultModel(result);
  const rows = ranked.map((seat): RoomRankingRow => ({
    seat: seat.row.seat,
    rank: seat.rank,
    displayName: seat.displayName,
    isSelf: seat.row.userId === screen.userId,
    avatar: toAvatar(seat.row),
    ...(seat.row.isRemoved ? { tag: '已退出' } : {}),
    detail: `${seat.cardName} · ${describeForeheadCost(seat.row)}`,
    value: `${seat.penalty} 枚罚签`,
  }));
  return (
    <section className="forehead-result" data-testid={TESTIDS.foreheadResult}>
      <RoomTaskHeading icon={<ActionArt name="seal" />} title="本局结束" />
      <NestedHeadings>
        <ul className="forehead-champions" role="list" aria-label="冠军">
          {champions.map((seat) => (
            <Champion key={seat.row.seat} seat={seat} isTied={champions.length > 1} />
          ))}
        </ul>
        <RoomRanking kind="standings" title="最终排名" rows={rows} />
        {unranked.length > 0 && (
          <section className="forehead-unranked">
            <PlacedHeading className="forehead-section-title">未上榜</PlacedHeading>
            <ul className="forehead-unranked-list" role="list">
              {unranked.map((seat) => (
                <Unranked key={seat.row.seat} seat={seat} />
              ))}
            </ul>
          </section>
        )}
      </NestedHeadings>
      <p className="ink-aside">
        {isTest
          ? '测试局，不计战绩和奖励'
          : `在本局猜过牌的注册玩家获得 ${GAME_COMPLETION_REWARDS.forehead.xpEarned} XP 和 ${GAME_PACK_REWARD_TEXT}`}
      </p>
      <SeatedPlayers screen={screen} />
    </section>
  );
}
