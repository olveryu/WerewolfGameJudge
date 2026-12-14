/**
 * Rankings for the UI gallery's ranking page (`UiGalleryRanking`, one per `?case=` id): every
 * use and state the shared `RoomRanking` draws — this round's board, the standings and the final
 * ranking, with ties, all-zero tables, a tag and reaction counts, and 15/20-seat tables — ranked
 * and barred by the shared `rankByScore` and `toRankingScoreBar`, so the screenshots pin the
 * component without a running room. The gallery composes no game (contracts/architecture
 * .contract.test.ts): the rows here are plain data in the shape the games pass.
 */
import { DrawingReactionCountList } from '@/features/drawing/components/DrawingReactionCountList';
import type { RoomRankingRoundRow, RoomRankingRow } from '@/features/room/components/RoomRanking';
import { rankByScore } from '@/features/room/model/rankByScore';
import { toRankingScoreBar } from '@/features/room/model/rankingBar';

type GalleryRanking =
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

const NAMES = [
  '小满',
  '阿青',
  '木木',
  '星河长明的北极狐',
  '大鹏',
  '可乐',
  '豆包',
  '一只会画画的猫头鹰',
  '橙子',
  '阿杰',
  '糖糖',
  '老王',
  '冬瓜',
  '七七',
  '桃子',
  '雪碧',
  '饭团',
  '布丁',
  '月亮不睡我不睡',
  '芒果',
] as const;

/** The viewer's seat in every case. */
const SELF_SEAT = 1;

function nameOf(seat: number): string {
  const name = NAMES[seat];
  if (name === undefined)
    throw new Error(`[FAIL-FAST] UI gallery ranking: no name for seat ${seat}`);
  return name;
}

function base(seat: number) {
  return {
    seat,
    displayName: nameOf(seat),
    isSelf: seat === SELF_SEAT,
    avatar: { seed: `gallery-ranking-${seat}`, url: null },
  };
}

interface RoundSeat {
  readonly total: number;
  readonly delta: number;
  readonly drawer?: boolean;
}

function roundRows(seats: readonly RoundSeat[]): readonly RoomRankingRoundRow[] {
  const ranked = rankByScore(
    seats.map((seat, index) => ({ ...seat, seat: index })),
    (entry) => entry.total,
  );
  const leader = Math.max(0, ...ranked.map((entry) => entry.total));
  return ranked.map(({ seat, total, delta, drawer, rank }) => ({
    ...base(seat),
    rank,
    ...(drawer === true
      ? {
          tag: '画手',
          detail: (
            <DrawingReactionCountList counts={{ flower: 3, egg: 1, tomato: 0 }} look="icon" />
          ),
        }
      : {}),
    delta,
    total,
    bar: toRankingScoreBar({ total, gain: delta, leader }),
  }));
}

interface FinalSeat {
  readonly total: number;
  readonly drawer?: boolean;
  readonly reactions?: { readonly flower: number; readonly egg: number; readonly tomato: number };
}

function scoreRows(seats: readonly FinalSeat[]): readonly RoomRankingRow[] {
  const ranked = rankByScore(
    seats.map((seat, index) => ({ ...seat, seat: index })),
    (entry) => entry.total,
  );
  const leader = Math.max(0, ...ranked.map((entry) => entry.total));
  return ranked.map(({ seat, total, drawer, reactions, rank }) => ({
    ...base(seat),
    rank,
    ...(drawer === true ? { tag: '画手' } : {}),
    ...(reactions === undefined
      ? {}
      : { detail: <DrawingReactionCountList counts={reactions} look="icon" /> }),
    value: `${total} 分`,
    bar: toRankingScoreBar({ total, gain: 0, leader }),
  }));
}

const ROUND_6: readonly RoundSeat[] = [
  { total: 420, delta: 100 },
  { total: 380, delta: 80 },
  { total: 300, delta: 120, drawer: true },
  { total: 260, delta: 0 },
  { total: 240, delta: 60 },
  { total: 120, delta: 20 },
];

const FINAL_6: readonly FinalSeat[] = [
  { total: 1040, reactions: { flower: 4, egg: 1, tomato: 0 } },
  { total: 860, reactions: { flower: 2, egg: 0, tomato: 1 } },
  { total: 860, reactions: { flower: 1, egg: 2, tomato: 0 } },
  { total: 520, reactions: { flower: 0, egg: 0, tomato: 0 } },
  { total: 480, reactions: { flower: 3, egg: 0, tomato: 2 } },
  { total: 120, reactions: { flower: 0, egg: 1, tomato: 0 } },
];

/** Scores that thin out down a long table, with a few ties. */
function longTable(count: number, top: number): readonly number[] {
  return Array.from({ length: count }, (_, index) =>
    Math.max(0, top - Math.floor(index / 2) * 90 - (index % 2) * 40),
  );
}

const GALLERY_RANKINGS: readonly { readonly id: string; readonly ranking: GalleryRanking }[] = [
  { id: 'round-6', ranking: { kind: 'round', title: '本轮得分', rows: roundRows(ROUND_6) } },
  {
    id: 'round-15',
    ranking: {
      kind: 'round',
      title: '本张得分',
      rows: roundRows(
        longTable(15, 3200).map((total, index) => ({
          total,
          delta: Math.min(total, [1000, 500, 0, 1500][index % 4] ?? 0),
        })),
      ),
    },
  },
  {
    id: 'round-20',
    ranking: {
      kind: 'round',
      title: '本轮得分',
      rows: roundRows(
        longTable(20, 1800).map((total, index) => ({
          total,
          delta: Math.min(total, [100, 60, 0, 40, 20][index % 5] ?? 0),
          drawer: index === 4,
        })),
      ),
    },
  },
  {
    id: 'round-all-zero',
    ranking: {
      kind: 'round',
      title: '本轮得分',
      rows: roundRows(
        Array.from({ length: 6 }, (_, index) => ({ total: 0, delta: 0, drawer: index === 0 })),
      ),
    },
  },
  {
    id: 'standings-8',
    ranking: {
      kind: 'standings',
      title: '玩家积分',
      rows: scoreRows([
        { total: 640 },
        { total: 520 },
        { total: 520, drawer: true },
        { total: 400 },
        { total: 360 },
        { total: 200 },
        { total: 80 },
        { total: 0 },
      ]),
    },
  },
  { id: 'final-6', ranking: { kind: 'final', title: '最终排名', rows: scoreRows(FINAL_6) } },
  {
    id: 'final-tie-first',
    ranking: {
      kind: 'final',
      title: '最终排名',
      rows: scoreRows([{ total: 900 }, { total: 900 }, { total: 640 }, { total: 300 }]),
    },
  },
  {
    id: 'final-all-zero',
    ranking: {
      kind: 'final',
      title: '最终排名',
      rows: scoreRows(Array.from({ length: 4 }, () => ({ total: 0 }))),
    },
  },
  {
    id: 'final-20',
    ranking: {
      kind: 'final',
      title: '最终排名',
      rows: scoreRows(
        longTable(20, 2400).map((total, index) => ({
          total,
          reactions: { flower: index % 4, egg: index % 3, tomato: index % 2 },
        })),
      ),
    },
  },
  {
    id: 'spotmatch-final',
    ranking: {
      kind: 'final',
      title: '最终排名',
      rows: [
        {
          ...base(0),
          rank: 1,
          detail: (
            <>
              率先出完
              <br />
              出对 12 · 误点 1
            </>
          ),
          value: '剩余 0 张',
          bar: { base: 1, gain: 0 },
        },
        {
          ...base(1),
          rank: 2,
          detail: '出对 9 · 误点 3',
          value: '剩余 3 张',
          bar: { base: 0.75, gain: 0 },
        },
        {
          ...base(2),
          rank: 3,
          detail: '出对 5 · 误点 0',
          value: '剩余 7 张',
          bar: { base: 5 / 12, gain: 0 },
        },
      ],
    },
  },
];

const GALLERY_RANKING_IDS = GALLERY_RANKINGS.map((entry) => entry.id);

export function selectGalleryRanking(id: string | null): GalleryRanking {
  const entry = GALLERY_RANKINGS.find((candidate) => candidate.id === id);
  if (entry === undefined) {
    throw new Error(
      `[FAIL-FAST] UI gallery ranking: no case "${id}" (?case= one of: ${GALLERY_RANKING_IDS.join(', ')})`,
    );
  }
  return entry.ranking;
}
