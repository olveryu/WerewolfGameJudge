import {
  getSecrethitlerPolicyPower,
  type SecrethitlerState,
  type SecrethitlerViewModel,
} from '@game-judge/game-engine/games/secrethitler/public';

import type { RoomTrack } from '@/features/room/model/RoomBoardStatus';

import { SECRETHITLER_POWER_COPY, SECRETHITLER_POWER_SHORT_COPY } from './secrethitlerPresentation';

type PolicyKind = 'liberal' | 'fascist';

const POLICY_LABELS: Record<PolicyKind, string> = { liberal: '自由派', fascist: '法西斯' };

function explainPolicyCell(state: SecrethitlerState, kind: PolicyKind, number: number): string {
  if (kind === 'liberal')
    return number === 5
      ? '施行第五张自由派政策后，自由派获胜。'
      : '施行五张自由派政策后，自由派获胜。';
  const power = getSecrethitlerPolicyPower(state.config.numberOfPlayers, number);
  const parts = [
    power === null
      ? '此格没有总统权力。'
      : `正常施行此政策后，总统执行${SECRETHITLER_POWER_COPY[power]}。`,
    '混乱自动施行政策时不触发总统权力。',
  ];
  if (number === 3) parts.push('三张法西斯政策施行后，希特勒当选总理将立即获胜。');
  if (number === 5) parts.push('五张法西斯政策施行后，解锁政策否决权。');
  if (number === 6) parts.push('施行第六张法西斯政策后，法西斯阵营获胜。');
  return parts.join('');
}

function buildPolicyTrack(
  state: SecrethitlerState,
  view: SecrethitlerViewModel,
  kind: PolicyKind,
): RoomTrack {
  const count = kind === 'liberal' ? 5 : 6;
  const enacted = kind === 'liberal' ? view.liberalPolicies : view.fascistPolicies;
  const label = POLICY_LABELS[kind];
  return {
    key: kind,
    layout: 'cells',
    heading: `${label}政策 ${enacted}/${count}`,
    accessibleLabel: `${label}政策轨道`,
    cells: Array.from({ length: count }, (_, index) => {
      const number = index + 1;
      const power =
        kind === 'fascist'
          ? getSecrethitlerPolicyPower(state.config.numberOfPlayers, number)
          : null;
      const effect =
        number === count ? '胜利' : power === null ? null : SECRETHITLER_POWER_COPY[power];
      const caption =
        number === count ? '胜利' : power === null ? null : SECRETHITLER_POWER_SHORT_COPY[power];
      // State source: view.liberalPolicies / view.fascistPolicies (engine public view).
      const isEnacted = number <= enacted;
      return {
        key: String(number),
        state: isEnacted ? (kind === 'liberal' ? 'success' : 'fail') : 'upcoming',
        value: String(number),
        caption,
        accessibleLabel: `${label}政策第${number}张${effect === null ? '' : `，${effect}`}，${isEnacted ? '已施行' : '未施行'}`,
        detail: {
          title: `${label}政策 ${number}`,
          body: explainPolicyCell(state, kind, number),
        },
      };
    }),
  };
}

/** Persistent public policy and election tracks, with read-only policy explanations. */
export function buildSecrethitlerRoomTracks(
  state: SecrethitlerState,
  view: SecrethitlerViewModel,
): readonly RoomTrack[] {
  return [
    buildPolicyTrack(state, view, 'liberal'),
    buildPolicyTrack(state, view, 'fascist'),
    {
      key: 'election',
      layout: 'dots',
      heading: '选举失败',
      accessibleLabel: '选举失败轨道',
      // State source: view.electionTracker.
      summary: `已失败 ${view.electionTracker} / 3 次 · 第 3 次混乱`,
      dots: [1, 2, 3].map((number) => {
        const failed = number <= view.electionTracker;
        return {
          key: String(number),
          state: failed ? 'fail' : 'upcoming',
          accessibleLabel: `选举失败第${number}次${number === 3 ? '，混乱' : ''}，${failed ? '已发生' : '未发生'}`,
        };
      }),
    },
  ];
}

/** The latest public result, e.g. "最近结果 · 政府通过"; null before the first one. */
export function getSecrethitlerLatestResult(state: SecrethitlerState): string | null {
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
