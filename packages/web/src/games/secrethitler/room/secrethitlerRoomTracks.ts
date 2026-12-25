import {
  SECRETHITLER_ELECTION_FAILURE_LIMIT,
  type SecrethitlerPolicy,
  type SecrethitlerView,
  type SecrethitlerViewModel,
} from '@game-judge/game-engine/games/secrethitler/public';

import ballot from '@/assets/journal/ballot.webp';
import { publicSeatPortrait, type RoomTrack } from '@/features/room/model/RoomBoardStatus';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';

import { CHAOS_RULE, POLICY_LABELS, policyPlan } from '../policyPlan';
import { SECRETHITLER_POWER_COPY, SECRETHITLER_POWER_SHORT_COPY } from './secrethitlerPresentation';

function buildPolicyTrack(
  playerCount: number,
  kind: SecrethitlerPolicy,
  enacted: number | null,
): RoomTrack {
  const plan = policyPlan(playerCount, kind);
  const label = POLICY_LABELS[kind];
  return {
    key: kind,
    layout: 'cells',
    settlement: 'enactment',
    heading: enacted === null ? `${label}政策` : `${label}政策 ${enacted}/${plan.length}`,
    accessibleLabel: `${label}政策轨道`,
    cells: plan.map(({ number, power, wins, focus, instructions }) => {
      const effect = wins ? '胜利' : power === null ? null : focus;
      const caption = wins ? '胜利' : power === null ? null : SECRETHITLER_POWER_SHORT_COPY[power];
      const isEnacted = enacted !== null && number <= enacted;
      const status = enacted === null ? '' : isEnacted ? '，已施行' : '，未施行';
      return {
        key: String(number),
        state: isEnacted ? (kind === 'liberal' ? 'success' : 'fail') : 'upcoming',
        value: String(number),
        caption,
        accessibleLabel: `${label}政策第${number}张${effect === null ? '' : `，${effect}`}${status}`,
        detail: {
          title: `${label}政策 ${number}`,
          focus: power === null ? focus : `正常施行 · ${focus}`,
          instructions,
          aside: power === null ? null : CHAOS_RULE,
        },
      };
    }),
  };
}

/** The unplayed board for configuration, without the live election counter. */
export function previewPolicyTracks(playerCount: number): readonly RoomTrack[] {
  return [
    buildPolicyTrack(playerCount, 'liberal', null),
    buildPolicyTrack(playerCount, 'fascist', null),
  ];
}

/** Only the live room shows the proposed government. No draft or individual vote is public. */
export function liveGovernmentTracks(
  state: SecrethitlerView,
  view: SecrethitlerViewModel,
  source: RoomSeatDataSource,
): readonly RoomTrack[] {
  const tracks = buildSecrethitlerRoomTracks(state, view);
  const { phase } = state;
  if (state.isAudioPlaying || (phase.kind !== 'election' && phase.kind !== 'voting')) return tracks;
  const { presidentSeat } = view;
  const candidate = phase.kind === 'voting' ? view.chancellorSeat : phase.preselectedChancellorSeat;
  if (presidentSeat === null || (phase.kind === 'voting' && candidate === null)) {
    throw new Error('[FAIL-FAST] Missing public government seats');
  }
  if (
    candidate !== null &&
    (!view.livingSeats.includes(candidate) || candidate === presidentSeat)
  ) {
    throw new Error('[FAIL-FAST] Invalid public chancellor candidate');
  }
  const heading = `${presidentSeat + 1} 号总统 · ${phase.kind === 'voting' ? '提名' : '预选'}总理`;
  const label = candidate === null ? null : String(candidate + 1);
  return [
    {
      key: 'government',
      layout: 'lineup',
      illustration: ballot,
      leader: publicSeatPortrait(source, presidentSeat),
      heading,
      accessibleLabel: `${heading}，${label === null ? '待预选' : `${label} 号`}`,
      positions: [{ key: 'chancellor', label }],
    },
    ...tracks,
  ];
}

/** Persistent public policy and election tracks, with read-only policy explanations. */
export function buildSecrethitlerRoomTracks(
  state: SecrethitlerView,
  view: SecrethitlerViewModel,
): readonly RoomTrack[] {
  return [
    buildPolicyTrack(state.config.numberOfPlayers, 'liberal', view.liberalPolicies),
    buildPolicyTrack(state.config.numberOfPlayers, 'fascist', view.fascistPolicies),
    {
      key: 'election',
      layout: 'dots',
      heading: '选举失败',
      accessibleLabel: '选举失败轨道',
      // State source: view.electionTracker.
      summary: `已失败 ${view.electionTracker} / ${SECRETHITLER_ELECTION_FAILURE_LIMIT} 次 · 第 ${SECRETHITLER_ELECTION_FAILURE_LIMIT} 次混乱`,
      dots: Array.from({ length: SECRETHITLER_ELECTION_FAILURE_LIMIT }, (_, index) => {
        const number = index + 1;
        const failed = number <= view.electionTracker;
        return {
          key: String(number),
          state: failed ? 'fail' : 'upcoming',
          accessibleLabel: `选举失败第${number}次${number === SECRETHITLER_ELECTION_FAILURE_LIMIT ? '，混乱' : ''}，${failed ? '已发生' : '未发生'}`,
        };
      }),
    },
  ];
}

/** The latest public result, e.g. "最近结果 · 政府通过"; null before the first one. */
export function getSecrethitlerLatestResult(state: SecrethitlerView): string | null {
  const lastResult = state.lastPublicResult;
  if (lastResult === null) return null;
  const copy =
    lastResult.kind === 'government'
      ? `政府${lastResult.approved ? '通过' : '未通过'}`
      : lastResult.kind === 'policy'
        ? `${lastResult.source === 'chaos' ? '混乱自动施行' : '施行'}${POLICY_LABELS[lastResult.policy]}政策`
        : lastResult.kind === 'veto'
          ? `总统${lastResult.approved ? '同意' : '拒绝'}否决`
          : `${SECRETHITLER_POWER_COPY[lastResult.action]}${lastResult.targetSeat === null ? '' : ` · ${lastResult.targetSeat + 1}号`}`;
  return `最近结果 · ${copy}`;
}
