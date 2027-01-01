import type { SecrethitlerView } from '@game-judge/game-engine/games/secrethitler/public';

import ballot from '@/assets/journal/ballot.webp';
import book from '@/assets/journal/book.webp';
import quill from '@/assets/journal/quill.webp';
import type { ActionDrawing } from '@/components/ActionArt';
import type { ElectionRow, ReviewBlock, RoomReviewDocument } from '@/features/room/review/types';

import { getRolePortrait } from '../assets/roleAvatars';
import {
  secrethitlerPolicyFascistImage,
  secrethitlerPolicyLiberalImage,
} from '../assets/secrethitlerPolicyImages';
import {
  secrethitlerVoteNoImage,
  secrethitlerVoteYesImage,
} from '../assets/secrethitlerVoteImages';
import { getSecrethitlerIdentityName } from '../components/SecrethitlerRoleCardAdapter';
import { governmentBallots, publicLineup, recordAvatar } from '../room/publicRecord';
import { SECRETHITLER_END_COPY, SECRETHITLER_POWER_COPY } from '../room/secrethitlerPresentation';
import { buildSecrethitlerRoomTracks } from '../room/secrethitlerRoomTracks';

const powerDrawings = {
  investigate: 'eye',
  specialElection: 'ballot',
  execute: 'target',
  policyPeek: 'cards',
} as const satisfies Record<keyof typeof SECRETHITLER_POWER_COPY, ActionDrawing>;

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
  const governments: ElectionRow[] = view.history.governments.map((record, index) => ({
    number: index + 1,
    president: record.presidentSeat,
    chancellor: record.chancellorSeat,
    ballots: governmentBallots(state, record),
    tone: record.outcome === 'passed' ? 'good' : record.outcome === 'rejected' ? 'evil' : 'muted',
    outcome:
      record.outcome === 'passed' ? '通过' : record.outcome === 'rejected' ? '否决' : '未完成',
    counts:
      record.voteCounts === null ? '未揭晓' : `${record.voteCounts.ja} : ${record.voteCounts.nein}`,
  }));
  const { policies, actions } = view.history;
  return [
    { kind: 'section', title: '政府选举', illustration: ballot },
    {
      kind: 'stats',
      items: [
        {
          label: '通过',
          value: `${view.history.governments.filter((row) => row.outcome === 'passed').length} 届`,
          illustration: secrethitlerVoteYesImage,
        },
        {
          label: '否决',
          value: `${view.history.governments.filter((row) => row.outcome === 'rejected').length} 届`,
          illustration: secrethitlerVoteNoImage,
        },
      ],
    },
    {
      kind: 'elections',
      steps: governments,
      mode: state.config.voteMode === 'public' ? '公投' : '暗投',
    },
    ...(policies.length
      ? ([
          { kind: 'section', title: '政策进程', illustration: book },
          {
            kind: 'policies',
            cards: policies.map((record) => ({
              image:
                record.policy === 'liberal'
                  ? secrethitlerPolicyLiberalImage
                  : secrethitlerPolicyFascistImage,
              label: record.policy === 'liberal' ? '自由派政策' : '法西斯政策',
              source: record.source === 'chaos' ? '混乱' : '政府',
            })),
          },
        ] as const)
      : []),
    ...(actions.length
      ? ([
          { kind: 'section', title: '总统行动', illustration: quill },
          {
            kind: 'powers',
            actions: actions.map((record) => ({
              label: SECRETHITLER_POWER_COPY[record.action],
              drawing: powerDrawings[record.action],
              actor: participant(record.presidentSeat),
              target: record.targetSeat === null ? [] : participant(record.targetSeat),
            })),
          },
        ] as const)
      : []),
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
  const { sections } = publicLineup(state);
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
              {
                label: '自由派政策',
                value: String(view.liberalPolicies),
                illustration: secrethitlerPolicyLiberalImage,
              },
              {
                label: '法西斯政策',
                value: String(view.fascistPolicies),
                illustration: secrethitlerPolicyFascistImage,
              },
            ],
          },
          { kind: 'tracks', tracks },
          ...historyBlocks(state),
          { kind: 'section', title: '本局配置' },
          { kind: 'configuration', sections },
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
