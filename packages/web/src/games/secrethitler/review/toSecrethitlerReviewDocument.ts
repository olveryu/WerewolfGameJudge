import type { SecrethitlerView } from '@game-judge/game-engine/games/secrethitler/public';

import ballot from '@/assets/journal/ballot.webp';
import shield from '@/assets/journal/shield.webp';
import { reviewConfiguration } from '@/features/room/review/reviewConfiguration';
import type {
  ReviewBlock,
  ReviewTimelineStep,
  RoomReviewDocument,
} from '@/features/room/review/types';

import { getRolePortrait } from '../assets/roleAvatars';
import { getSecrethitlerIdentityName } from '../components/SecrethitlerRoleCardAdapter';
import { governmentBallots, publicLineup, recordAvatar } from '../room/publicRecord';
import { SECRETHITLER_END_COPY, SECRETHITLER_POWER_COPY } from '../room/secrethitlerPresentation';
import { buildSecrethitlerRoomTracks } from '../room/secrethitlerRoomTracks';

function historyBlocks(state: SecrethitlerView): readonly ReviewBlock[] {
  const view = state.model;
  const participant = (seat: number) => {
    const player = view.seats.find((entry) => entry.seat === seat);
    if (!player) throw new Error(`[FAIL-FAST] Missing presidential action seat ${seat}`);
    return [
      { kind: 'seat', seat, avatar: recordAvatar(state, seat), tone: 'neutral' },
      { kind: 'text', text: player.displayName, tone: 'neutral' },
    ] as const;
  };
  const governments: ReviewTimelineStep[] = view.history.governments.map((record, index) => ({
    title: `第 ${index + 1} 次政府提名`,
    ballots: governmentBallots(state, record),
    illustration: ballot,
    tone: record.outcome === 'passed' ? 'good' : 'muted',
    lines: [
      [
        {
          kind: 'text',
          tone: 'neutral',
          text: `总统 ${record.presidentSeat + 1} 号 · 总理 ${record.chancellorSeat + 1} 号 · ${record.outcome === 'passed' ? '通过' : record.outcome === 'rejected' ? '未通过' : '未完成'}`,
        },
      ],
      [
        {
          kind: 'text',
          tone: 'neutral',
          text:
            record.voteCounts !== null
              ? `${record.votes === null ? '暗投' : '公投'}：赞成 ${record.voteCounts.ja} 票，反对 ${record.voteCounts.nein} 票`
              : '尚未揭晓选票',
        },
      ],
    ],
  }));
  return [
    { kind: 'section', title: '政府选举' },
    { kind: 'timeline', steps: governments },
    { kind: 'section', title: '政策进程' },
    {
      kind: 'timeline',
      steps: view.history.policies.map((record, index) => ({
        title: `第 ${index + 1} 张政策`,
        tone: record.policy === 'liberal' ? 'good' : 'evil',
        lines: [
          [
            {
              kind: 'text',
              tone: 'neutral',
              text: `${record.policy === 'liberal' ? '自由派' : '法西斯'}政策 · ${record.source === 'chaos' ? '三次失败自动施行' : '政府施行'}`,
            },
          ],
        ],
      })),
    },
    { kind: 'section', title: '总统行动' },
    {
      kind: 'timeline',
      steps: view.history.actions.map((record) => ({
        title: SECRETHITLER_POWER_COPY[record.action],
        illustration: shield,
        tone: 'neutral',
        lines: [
          [
            {
              kind: 'text',
              tone: 'neutral',
              text: '总统',
            },
            ...participant(record.presidentSeat),
            ...(record.targetSeat === null
              ? []
              : [
                  { kind: 'text', text: '目标', tone: 'neutral' } as const,
                  ...participant(record.targetSeat),
                ]),
          ],
        ],
      })),
    },
  ];
}

/** Builds the ended round's public verdict, identities and complete public action facts. */
export function toSecrethitlerReviewDocument(input: {
  readonly state: SecrethitlerView;
  readonly roomCode: string;
}): RoomReviewDocument {
  const { state, roomCode } = input;
  if (state.phase.kind !== 'ended')
    throw new Error(`[FAIL-FAST] Secrethitler review built in phase ${state.phase.kind}`);
  const view = state.model;
  const winner = state.phase.winner;
  const { sections, settings } = publicLineup(state);
  const tracks = buildSecrethitlerRoomTracks(state, view).map((track) =>
    track.layout === 'cells'
      ? { ...track, cells: track.cells.map((cell) => ({ ...cell, detail: null })) }
      : track,
  );
  return {
    presentation: 'journal',
    roundKey: `game-${state.gameSequence}`,
    kicker: `第 ${state.gameSequence} 局 · 终局`,
    fileStem: `secrethitler-${roomCode}-${state.gameSequence}`,
    pages: [
      {
        key: 'result',
        label: null,
        blocks: [
          { kind: 'section', title: '本局配置' },
          { ...reviewConfiguration(sections, getRolePortrait, settings), tracks },
          {
            kind: 'hero',
            headline: [
              { kind: 'text', text: `${winner === 'liberal' ? '自由派' : '法西斯阵营'}获胜` },
            ],
            tone: winner === 'liberal' ? 'good' : 'evil',
            stamps: [],
            byline: SECRETHITLER_END_COPY[state.phase.reason],
          },
          {
            kind: 'stats',
            items: [
              { label: '自由派政策', value: String(view.liberalPolicies) },
              { label: '法西斯政策', value: String(view.fascistPolicies) },
            ],
          },
          ...historyBlocks(state),
          { kind: 'section', title: '全员身份' },
          {
            kind: 'roster',
            columns: 1,
            rows: view.seats.map((player) => {
              if (player.identity === null)
                throw new Error(`[FAIL-FAST] Missing ended identity ${player.seat}`);
              const faction = player.identity === 'liberal' ? 'liberal' : 'fascist';
              const won = faction === winner;
              const isOut = !view.livingSeats.includes(player.seat);
              return {
                seat: player.seat,
                seatTone: faction === 'liberal' ? 'good' : 'evil',
                name: player.displayName,
                avatar: recordAvatar(state, player.seat),
                portrait: getRolePortrait(player.identity),
                role: getSecrethitlerIdentityName(player.identity),
                tag: isOut ? { text: '已处决', tone: 'out' } : undefined,
                status: won ? '获胜' : '落败',
                statusTone: won ? 'highlight' : 'muted',
                isOut,
              };
            }),
          },
        ],
      },
    ],
  };
}
