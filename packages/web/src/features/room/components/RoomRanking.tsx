import './RoomRanking.css';

import { Fragment, type ReactNode } from 'react';

import cup from '@/assets/journal/cup.svg';
import medal from '@/assets/journal/medal.webp';
import sky from '@/assets/journal/sky.webp';
import { Avatar } from '@/components/avatar/Avatar';
import { Badge } from '@/components/Badge';
import { InkWash } from '@/components/InkWash';
import { PlacedHeading } from '@/components/SectionHeading';
import { TESTIDS } from '@/testids';

import { formatRankingNumber } from '../model/rankByScore';
import type { RoomRankingAvatar } from '../model/rankingAvatar';
import { RankingHeading } from './RankingHeading';

interface RoomRankingRowBase {
  readonly seat: number;
  /** Competition rank from the game (1, 2, 2, 4); rows arrive sorted by it. */
  readonly rank: number;
  readonly displayName: string;
  readonly isSelf: boolean;
  readonly avatar: RoomRankingAvatar | null;
  /** A short label after the name (「画手」); never a suffix in `displayName`. */
  readonly tag?: string;
  /** One line under the name: counts, reaction icons or what the player did, owned by the game. */
  readonly detail?: ReactNode;
  /** Per-player receipts cannot be collapsed into a shared winning score. */
  readonly showDetailOnTie?: boolean;
}

/** A frozen identity and its cost; departing before solving leaves the seat unranked. */
export interface CardRankingRow {
  readonly seat: number;
  readonly rank: number | null;
  readonly displayName: string;
  readonly card: string;
  readonly artwork: string;
  readonly detail: string;
  readonly penalty: number;
  readonly tag?: string;
}

function CardRanking({ rows, selfSeat }: { rows: readonly CardRankingRow[]; selfSeat?: number }) {
  return (
    <ol className="card-ranking" role="list" aria-label="最终排名">
      {rows.map(({ seat, rank, displayName, card, artwork, detail, penalty, tag }, index) => {
        const tied =
          rank !== null && (rows[index - 1]?.rank === rank || rows[index + 1]?.rank === rank);
        return (
          <li
            key={seat}
            data-testid={rank === null ? TESTIDS.foreheadUnranked(seat) : TESTIDS.roomRankingRow}
            data-first={rank === 1 || undefined}
            data-out={rank === null || undefined}
            aria-current={seat === selfSeat || undefined}
          >
            <div data-testid={rank === 1 ? TESTIDS.foreheadChampion(seat) : undefined}>
              {rank === null ? (
                <span>
                  <span>退出</span>
                  <span>未上榜</span>
                </span>
              ) : (
                <span role="img" aria-label={`第 ${rank} 名`}>
                  {rank === 1 && <InkWash src={medal} />}
                  <b>{rank}</b>
                  {tied && (
                    <small>
                      并列<span className="visually-hidden">第 {rank}</span>
                    </small>
                  )}
                </span>
              )}
              <InkWash src={artwork} className="card-ranking-art" />
              <span className="card-ranking-copy">
                <strong>{card}</strong>
                <span>
                  {seat + 1} 号 <bdi>{displayName}</bdi>
                  {tag && (
                    <Badge tone="muted" size="xs">
                      {tag}
                    </Badge>
                  )}
                </span>
                <small>{detail}</small>
              </span>
              <strong className="card-ranking-cost">
                <span aria-hidden>罚</span>
                {penalty}
                <span className="visually-hidden"> 枚罚签</span>
              </strong>
            </div>
          </li>
        );
      })}
    </ol>
  );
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
  readonly valueArt?: string;
  /** Comparable points only; penalties and remaining cards have no score bar. */
  readonly points?: number;
  readonly delta?: never;
  readonly total?: never;
}

type RoomRankingProps =
  | {
      readonly kind: 'round';
      readonly title: string;
      /** The two number columns' names, in the title's own words (「本轮」「总分」, 「本张」「总分」). */
      readonly columns: readonly [delta: string, total: string];
      readonly rows: readonly RoomRankingRoundRow[];
    }
  | {
      readonly kind: 'standings' | 'final';
      readonly title: string;
      readonly rows: readonly RoomRankingRow[];
    };

/** A row with its number cells already drawn for its kind. */
interface RankingStrip {
  readonly row: RoomRankingRowBase;
  readonly numbers: ReactNode;
  readonly share?: number;
}

function fail(kind: RoomRankingProps['kind'], problem: string): never {
  throw new Error(`[FAIL-FAST] ranking(RoomRanking:${kind}): ${problem}`);
}

/** Rows come ranked by the game; a broken order, seat or round total is a mapping bug, not data. */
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
  }
  const [first] = props.rows;
  if (first !== undefined && first.rank !== 1) {
    fail(props.kind, `rank ${first.rank} at seat ${first.seat} breaks order`);
  }
  if (props.kind !== 'round') {
    const top = props.rows[0]?.points;
    for (const { points, seat } of props.rows) {
      if (
        points !== undefined &&
        (!Number.isFinite(points) || points < 0 || top === undefined || points > top)
      ) {
        fail(props.kind, `seat ${seat} points ${points} outside 0..${top}`);
      }
    }
  } else {
    for (const row of props.rows) {
      if (row.delta < 0 || row.total < row.delta) {
        fail(
          props.kind,
          `seat ${row.seat} delta ${row.delta} total ${formatRankingNumber(row.total)}`,
        );
      }
    }
  }
}

/** Narrows by `kind` once, so the shared strip never probes a row for fields. */
function toRankingStrips(props: RoomRankingProps): readonly RankingStrip[] {
  switch (props.kind) {
    case 'round': {
      const [deltaName, totalName] = props.columns;
      return props.rows.map((row) => ({
        row,
        numbers: (
          <span className="room-ranking-scores">
            <span className="room-ranking-delta" data-zero={row.delta === 0 || undefined}>
              <span className="visually-hidden">{deltaName}</span>+{formatRankingNumber(row.delta)}
            </span>
            <span className="room-ranking-total">
              <span className="visually-hidden">{totalName}</span>
              {formatRankingNumber(row.total)}
            </span>
          </span>
        ),
      }));
    }
    case 'standings':
    case 'final': {
      const top = props.rows[0]?.points;
      return props.rows.map((row) => ({
        row,
        share:
          top !== undefined && top > 0 && row.points !== undefined && row.points > 0
            ? row.points / top
            : undefined,
        numbers: (
          <span className="room-ranking-value" data-testid={TESTIDS.roomRankingValue}>
            {row.valueArt && <InkWash src={row.valueArt} className="room-ranking-value-art" />}
            {row.value}
          </span>
        ),
      }));
    }
  }
}

function RankingAvatar({
  avatar,
  seat,
  look,
}: {
  readonly avatar: RoomRankingAvatar | null;
  readonly seat: number;
  readonly look: 'row' | 'champion';
}) {
  return (
    <span className="room-ranking-avatar" data-look={look} aria-hidden="true">
      {avatar ? (
        <Avatar userId={avatar.seed} avatarUrl={avatar.url} size="fill" />
      ) : (
        `${seat + 1}号`
      )}
    </span>
  );
}

/**
 * Every first place of a final ranking in one banner: their avatars beside one
 * trophy, 「并列第 1」 when more than one, their names, the shared value and, for a lone winner,
 * the game's detail line.
 */
function ChampionBanner({ champions }: { readonly champions: readonly RankingStrip[] }) {
  const [lead] = champions;
  if (lead === undefined) throw new Error('[FAIL-FAST] ranking(RoomRanking:final): no champion');
  const isTie = champions.length > 1;
  return (
    <div
      className="room-ranking-champion ink-scene"
      role="group"
      aria-label="冠军"
      data-tie={isTie || undefined}
      data-testid={TESTIDS.roomRankingChampion}
    >
      <InkWash src={sky} className="ink-landscape" />
      <span className="room-ranking-champion-faces">
        {champions.map(({ row }) => (
          <RankingAvatar key={row.seat} seat={row.seat} avatar={row.avatar} look="champion" />
        ))}
      </span>
      <span className="room-ranking-champion-text">
        <span className="visually-hidden">第 1 名</span>
        <span className="room-ranking-champion-label">
          <span className="room-ranking-stamp">{isTie ? '并列第 1' : '冠军'}</span>
          <span className="room-ranking-champion-name">
            {champions.map(({ row }, index) => (
              <Fragment key={row.seat}>
                {index > 0 && '、'}
                <span aria-current={row.isSelf || undefined}>
                  <bdi>{row.displayName}</bdi>
                  {isTie && row.showDetailOnTie && row.detail !== undefined && (
                    <span className="room-ranking-champion-detail" data-surface="primary">
                      {row.detail}
                    </span>
                  )}
                </span>
              </Fragment>
            ))}
          </span>
        </span>
        {lead.numbers}
        {!isTie && lead.row.detail !== undefined && (
          // data-surface: inline content in the detail (reaction counts) reads its ink for a solid primary surface.
          <span className="room-ranking-champion-detail" data-surface="primary">
            {lead.row.detail}
          </span>
        )}
      </span>
      <InkWash src={cup} className="room-ranking-champion-cup" />
    </div>
  );
}

/**
 * The one player ranking in a room. Rows arrive ranked; `kind` picks this round's board (the
 * round's points and the running total in two named columns), the standings (one value column)
 * or the final ranking (every first place in one champion banner above the rest, unless everyone
 * ties for first). Each player is a strip: rank, avatar, name with its tag, the game's
 * detail line, then the numbers; first place is tinted, the viewer marked in the margin. The
 * title is a `PlacedHeading`, so its level comes from where the ranking is placed.
 */
export function RoomRanking(
  props: RoomRankingProps | { kind: 'cards'; rows: readonly CardRankingRow[]; selfSeat?: number },
) {
  if (props.kind === 'cards') return <CardRanking {...props} />;
  assertRankingContract(props);
  const strips = toRankingStrips(props);
  const hasChampion = props.kind === 'final' && props.rows.some((row) => row.rank !== 1);
  const champions = hasChampion ? strips.filter(({ row }) => row.rank === 1) : [];
  const listed = hasChampion ? strips.filter(({ row }) => row.rank !== 1) : strips;
  return (
    <section className="room-ranking" data-kind={props.kind}>
      {hasChampion && <ChampionBanner champions={champions} />}
      <div className="room-ranking-board">
        {props.kind === 'final' ? (
          <RankingHeading art={medal} title={props.title} />
        ) : (
          <div className="room-ranking-head">
            <PlacedHeading className="room-ranking-title">{props.title}</PlacedHeading>
            {props.kind === 'round' && (
              <span className="room-ranking-columns" aria-hidden="true">
                <span>{props.columns[0]}</span>
                <span className="room-ranking-column-total">{props.columns[1]}</span>
              </span>
            )}
          </div>
        )}
        {/* role="list": WebKit drops list semantics from a list styled without markers; a screen reader then cannot count the ranks. */}
        <ol className="room-ranking-list" role="list">
          {listed.map(({ row, numbers, share }) => (
            <li
              key={row.seat}
              className="room-ranking-row"
              data-testid={TESTIDS.roomRankingRow}
              data-first={row.rank === 1 || undefined}
              aria-current={row.isSelf ? 'true' : undefined}
            >
              <span
                className="room-ranking-rank"
                role="img"
                aria-label={`第 ${row.rank} 名`}
                data-first={row.rank === 1 || undefined}
              >
                <span aria-hidden="true">{row.rank}</span>
              </span>
              <RankingAvatar seat={row.seat} avatar={row.avatar} look="row" />
              <span className="room-ranking-who">
                <span className="room-ranking-title-line">
                  <span className="room-ranking-name">{row.displayName}</span>
                  {row.tag !== undefined && (
                    <Badge tone="muted" size="xs">
                      {row.tag}
                    </Badge>
                  )}
                </span>
                {row.detail !== undefined && (
                  <span className="room-ranking-detail">{row.detail}</span>
                )}
              </span>
              {numbers}
              {share !== undefined && (
                <span
                  className="room-ranking-bar"
                  aria-hidden
                  style={{ '--rank-share': `${share * 100}%` }}
                />
              )}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
