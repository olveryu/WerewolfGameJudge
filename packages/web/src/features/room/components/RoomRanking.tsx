import './RoomRanking.css';

import type { ReactNode } from 'react';

import { Avatar } from '@/components/avatar/Avatar';
import { Badge } from '@/components/Badge';
import { SectionHeading } from '@/components/SectionHeading';
import IconTrophyOutline from '~icons/ion/trophy-outline';

import type { RoomRankingAvatar } from '../model/rankingAvatar';
import type { RoomRankingBar } from '../model/rankingBar';

interface RoomRankingRowBase {
  readonly seat: number;
  /** Competition rank from the game (1, 2, 2, 4); rows arrive sorted by it. */
  readonly rank: number;
  readonly displayName: string;
  readonly isSelf: boolean;
  readonly avatar: RoomRankingAvatar;
  /** A short label after the name (DrawGuess 「画手」); never a suffix in `displayName`. */
  readonly tag?: string;
  /** One line under the name: counts or reaction icons, owned by the game. */
  readonly detail?: ReactNode;
  readonly bar: RoomRankingBar;
}

/** This round's board: the round's points (`delta`) on the running total. */
export interface RoomRankingRoundRow extends RoomRankingRowBase {
  readonly delta: number;
  readonly total: number;
  readonly value?: never;
}

/** Standings and final ranking: one value the game formats (「1040 分」「剩余 3 张」). */
export interface RoomRankingRow extends RoomRankingRowBase {
  readonly value: string;
  readonly delta?: never;
  readonly total?: never;
}

type RoomRankingProps =
  | {
      readonly kind: 'round';
      readonly title: string;
      readonly rows: readonly RoomRankingRoundRow[];
    }
  | {
      readonly kind: 'standings' | 'final';
      readonly title: string;
      readonly rows: readonly RoomRankingRow[];
    };

interface RankingCell {
  readonly row: RoomRankingRowBase;
  readonly delta: ReactNode;
  readonly leading: ReactNode;
  readonly trailing: ReactNode;
}

function fail(kind: RoomRankingProps['kind'], problem: string): never {
  throw new Error(`[FAIL-FAST] ranking(RoomRanking:${kind}): ${problem}`);
}

/** Rows come ranked by the game; a broken order, seat or fraction is a mapping bug, not data. */
function assertRankingContract(props: RoomRankingProps): void {
  const seen = new Set<number>();
  let previousRank = 1;
  for (const row of props.rows) {
    if (!Number.isInteger(row.rank) || row.rank < previousRank) {
      fail(props.kind, `rank ${row.rank} at seat ${row.seat} breaks order`);
    }
    previousRank = row.rank;
    if (seen.has(row.seat)) fail(props.kind, `duplicate seat ${row.seat}`);
    seen.add(row.seat);
    const { base, gain } = row.bar;
    if (base < 0 || gain < 0 || base + gain > 1) {
      fail(props.kind, `seat ${row.seat} bar ${base}+${gain}`);
    }
  }
  const [first] = props.rows;
  if (first !== undefined && first.rank !== 1) {
    fail(props.kind, `rank ${first.rank} at seat ${first.seat} breaks order`);
  }
  if (props.kind === 'round') {
    for (const row of props.rows) {
      if (row.delta < 0 || row.total < row.delta) {
        fail(props.kind, `seat ${row.seat} delta ${row.delta} total ${row.total}`);
      }
    }
  }
}

function RankingBar({ bar }: { readonly bar: RoomRankingBar }) {
  return (
    <span
      className="room-ranking-bar"
      aria-hidden="true"
      style={{ '--ranking-bar-base': bar.base, '--ranking-bar-gain': bar.gain }}
    />
  );
}

/** Narrows by `kind` once, so the shared cell never probes a row for fields. */
function toRankingCells(props: RoomRankingProps): readonly RankingCell[] {
  switch (props.kind) {
    case 'round':
      return props.rows.map((row) => ({
        row,
        delta: (
          <span className="room-ranking-delta" data-zero={row.delta === 0 || undefined}>
            <span className="visually-hidden">本轮</span>+{row.delta}
          </span>
        ),
        leading: null,
        trailing: (
          <span className="room-ranking-total">
            <span className="room-ranking-total-value">
              <span className="room-ranking-total-label">总分</span>
              {row.total}
            </span>
            <RankingBar bar={row.bar} />
          </span>
        ),
      }));
    case 'standings':
    case 'final':
      return props.rows.map((row) => ({
        row,
        delta: null,
        leading: <span className="room-ranking-value">{row.value}</span>,
        trailing: <RankingBar bar={row.bar} />,
      }));
  }
}

/**
 * The one player ranking in a room. Rows arrive ranked; `kind` picks this round's board (the
 * round's points on the running total, two columns), the standings (one column) or the final
 * ranking (every rank-1 row as a spotlight card unless everyone ties for first). The title is a
 * `SectionHeading`, so its level comes from where the ranking is placed.
 */
export function RoomRanking(props: RoomRankingProps) {
  assertRankingContract(props);
  const hasChampion = props.kind === 'final' && props.rows.some((row) => row.rank !== 1);
  return (
    <section className="room-ranking" data-kind={props.kind}>
      <SectionHeading tier="group">{props.title}</SectionHeading>
      {/* role="list": WebKit drops list semantics from an unmarked grid list; a screen reader then cannot count the ranks. */}
      <ol className="room-ranking-list" role="list">
        {toRankingCells(props).map(({ row, delta, leading, trailing }) => {
          const isChampion = hasChampion && row.rank === 1;
          return (
            <li
              key={row.seat}
              className="room-ranking-row"
              data-champion={isChampion || undefined}
              data-wide={(props.kind === 'round' && row.detail !== undefined) || undefined}
              aria-current={row.isSelf ? 'true' : undefined}
            >
              <span className="room-ranking-avatar">
                <span className="room-ranking-avatar-image" aria-hidden="true">
                  <Avatar userId={row.avatar.seed} avatarUrl={row.avatar.url} size="fill" />
                </span>
                {isChampion ? (
                  <span className="room-ranking-trophy" aria-hidden="true">
                    <IconTrophyOutline />
                  </span>
                ) : (
                  <span
                    className="room-ranking-rank"
                    role="img"
                    aria-label={`第 ${row.rank} 名`}
                    data-first={row.rank === 1 || undefined}
                  >
                    <span aria-hidden="true">{row.rank}</span>
                  </span>
                )}
              </span>
              <span className="room-ranking-body">
                {isChampion ? <span className="visually-hidden">第 1 名</span> : null}
                <span className="room-ranking-head">
                  {/* Name and tag stay together; the round tile sits apart at the end. */}
                  <span className="room-ranking-name-group">
                    <span className="room-ranking-name" data-self={row.isSelf || undefined}>
                      {row.displayName}
                    </span>
                    {row.tag !== undefined && (
                      <span className="room-ranking-tag">
                        <Badge tone="muted">{row.tag}</Badge>
                      </span>
                    )}
                  </span>
                  {delta}
                </span>
                {leading}
                {row.detail !== undefined && (
                  <span className="room-ranking-detail">{row.detail}</span>
                )}
                {isChampion ? null : trailing}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
