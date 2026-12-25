import type {
  SecrethitlerEndReason,
  SecrethitlerPhaseKind,
  SecrethitlerView,
  SecrethitlerViewModel,
  SecrethitlerVoteMode,
} from '@game-judge/game-engine/games/secrethitler/public';

import { stepOffer, type TaskOffer } from '@/features/room/hooks/useRoomTasks';

/** The actor may owe an input even when there is no button (board powers and private results). */
export function governmentTask(
  state: SecrethitlerView,
  view: SecrethitlerViewModel | null,
): TaskOffer | null {
  if (!view || view.mySeat === null) return null;
  const { phase, actionId: decision } = state;
  const seat = view.mySeat;
  const zone = { decision, entry: 'zone', keys: ['game-action'] } as const;
  switch (phase.kind) {
    case 'night':
      return stepOffer(state.gameSequence, view.step, 'secrethitler.step.submit');
    case 'voting':
      return view.livingSeats.includes(seat)
        ? {
            ...zone,
            action: 'vote',
            commands: ['secrethitler.government.castVote'],
            answered: view.myVote !== null,
          }
        : null;
    case 'legislativeChancellor':
      return phase.chancellorSeat === seat
        ? { ...zone, action: 'resolve', commands: ['secrethitler.policy.chancellorResolve'] }
        : null;
    case 'election': {
      if (phase.presidentSeat !== seat) return null;
      const step = phase.preselectedChancellorSeat === null ? 'preselect' : 'final';
      return {
        ...zone,
        action: 'nominate',
        step,
        commands: [
          step === 'preselect'
            ? 'secrethitler.government.preselect'
            : 'secrethitler.government.nominate',
        ],
      };
    }
    case 'legislativePresident':
      return phase.presidentSeat === seat
        ? { ...zone, action: 'discard', commands: ['secrethitler.policy.presidentDiscard'] }
        : null;
    case 'vetoResponse':
      return phase.presidentSeat === seat
        ? { ...zone, action: 'veto', commands: ['secrethitler.policy.vetoRespond'] }
        : null;
    case 'executive':
      if (phase.presidentSeat !== seat) return null;
      return phase.power === 'policyPeek'
        ? { ...zone, action: phase.power, commands: ['secrethitler.action.acknowledgePolicyPeek'] }
        : {
            decision,
            action: phase.power,
            entry: 'seat',
            commands: [`secrethitler.action.${phase.power}`],
            disabled: phase.eligibleSeats.length === 0,
          };
    case 'investigationResult':
      return phase.presidentSeat === seat && view.myInvestigation != null
        ? {
            decision,
            action: 'investigationResult',
            entry: 'result',
            commands: ['secrethitler.action.acknowledgeInvestigation'],
          }
        : null;
    default:
      return null;
  }
}

export const SECRETHITLER_PHASE_LABELS: Readonly<Record<SecrethitlerPhaseKind, string>> = {
  lobby: '等待入座',
  viewing: '查看身份',
  night: '首夜互认',
  election: '提名总理',
  voting: '政府投票',
  legislativePresident: '总统弃牌',
  legislativeChancellor: '总理施政',
  vetoResponse: '回应否决',
  publicResult: '结果展示',
  executive: '总统权力',
  investigationResult: '调查结果',
  ended: '本局结束',
};

export const SECRETHITLER_END_COPY: Readonly<Record<SecrethitlerEndReason, string>> = {
  liberalPolicies: '已施行五张自由派政策',
  fascistPolicies: '已施行六张法西斯政策',
  hitlerExecuted: '希特勒被处决',
  hitlerElected: '法西斯政策达到三张后，希特勒当选总理',
};

export const SECRETHITLER_POWER_COPY = {
  investigate: '调查',
  specialElection: '特别选举',
  execute: '处决',
  policyPeek: '政策预览',
} as const;

/** The same powers in at most two characters, for the caption under a 32px policy space. */
export const SECRETHITLER_POWER_SHORT_COPY = {
  investigate: '调查',
  specialElection: '特选',
  execute: '处决',
  policyPeek: '预览',
} as const satisfies Record<keyof typeof SECRETHITLER_POWER_COPY, string>;

/** Formats the public election-result policy selected when the room is created. */
export function formatSecrethitlerVoteMode(voteMode: SecrethitlerVoteMode): string {
  return voteMode === 'public' ? '公投' : '暗投';
}

/** Public first-night progress label, never a private identity or seat. */
export function getSecrethitlerNightStepLabel(): string {
  return '坏人互认';
}

function nightInstruction(
  state: SecrethitlerView,
  view: SecrethitlerViewModel,
): { readonly message: string; readonly action: string | null } {
  if (state.phase.kind !== 'night') throw new Error('Night instruction requires night phase');
  if (view.mySeat === null) return { message: '等待首夜互认完成', action: null };
  const viewAction = view.step?.actions.find((action) => action.kind === 'view');
  const canView = view.step?.isActor === true && viewAction?.availability.kind === 'available';
  return {
    message: !canView
      ? view.hasViewedNight
        ? '信息已查看，等待本步其他玩家查看'
        : '请保持闭眼，等待本步玩家查看'
      : '请点击「查看夜间信息」',
    action: canView ? '查看夜间信息' : null,
  };
}
/** Formats an occupied seat using public profile data only. */
export function secrethitlerSeatLabel(view: SecrethitlerViewModel, seat: number): string {
  const player = view.seats.find((candidate) => candidate.seat === seat);
  if (player === undefined) throw new Error(`Missing Secret Hitler seat ${seat}`);
  return `${seat + 1} 号 · ${player.displayName}`;
}

/** Personal guidance and the protected action entry for the current viewer. */
export function secrethitlerInstruction(
  state: SecrethitlerView,
  view: SecrethitlerViewModel,
): { readonly message: string; readonly action: string | null } {
  const seat = view.mySeat;
  const living = seat !== null && view.livingSeats.includes(seat);
  switch (state.phase.kind) {
    case 'lobby':
      return { message: '等待房主分配身份', action: null };
    case 'viewing':
      return {
        message: seat === null ? '等待玩家查看身份' : '请私下查看自己的身份，等待房主开始首夜',
        action: null,
      };
    case 'night':
      return nightInstruction(state, view);
    case 'election':
      if (state.isAudioPlaying)
        return {
          message: seat === null ? '等待首夜结束' : '互认结束，请闭眼等待电子主持通知睁眼',
          action: null,
        };
      return {
        message:
          state.phase.preselectedChancellorSeat === null
            ? seat === state.phase.presidentSeat
              ? '请选择一位候选人'
              : '等待总统预选'
            : seat === state.phase.presidentSeat
              ? '请确认最终人选'
              : '等待总统确认最终人选',
        action:
          seat === state.phase.presidentSeat
            ? state.phase.preselectedChancellorSeat === null
              ? '预选总理'
              : '最终提名'
            : null,
      };
    case 'voting':
      return {
        message: living
          ? view.myVote === null
            ? state.config.voteMode === 'public'
              ? '请秘密投票，全员提交后同时公开选票'
              : '请秘密投票，全员提交后只公布赞成 / 反对票数'
            : '已投票，揭晓前可以改票'
          : '等待存活玩家投票',
        action: living ? (view.myVote === null ? '秘密投票' : '修改选票') : null,
      };
    case 'legislativePresident':
      return {
        message: '总统私下弃一张政策，将剩余两张交给总理',
        action: seat === state.phase.presidentSeat ? '查看并弃牌' : null,
      };
    case 'legislativeChancellor':
      return {
        message: state.phase.vetoRejected
          ? '总统拒绝否决，总理必须施行一张政策'
          : '总理私下施行一张政策',
        action: seat === state.phase.chancellorSeat ? '查看并施政' : null,
      };
    case 'vetoResponse':
      return {
        message: '总理请求否决，等待总统回应',
        action: seat === state.phase.presidentSeat ? '回应否决' : null,
      };
    case 'publicResult':
      return {
        message: '正在展示结果',
        action: null,
      };
    case 'executive':
      return {
        message: `等待总统执行${SECRETHITLER_POWER_COPY[state.phase.power]}`,
        // A targeted power is used on the seats themselves (picked live, confirmed in the zone);
        // only the policy peek, which has no target, is a key that opens its sheet.
        action:
          seat === state.phase.presidentSeat && state.phase.power === 'policyPeek'
            ? SECRETHITLER_POWER_COPY[state.phase.power]
            : null,
      };
    case 'investigationResult':
      return {
        message: seat === state.phase.presidentSeat ? '请确认私密调查结果' : '等待总统确认调查结果',
        action: null,
      };
    case 'ended':
      return { message: SECRETHITLER_END_COPY[state.phase.reason], action: null };
  }
}

/** The public match status and tracks wait until roles are viewed and first-night narration ends. */
export function shouldShowMatchSummary(state: SecrethitlerView): boolean {
  return (
    state.phase.kind !== 'lobby' &&
    state.phase.kind !== 'viewing' &&
    state.phase.kind !== 'night' &&
    !state.isAudioPlaying
  );
}
