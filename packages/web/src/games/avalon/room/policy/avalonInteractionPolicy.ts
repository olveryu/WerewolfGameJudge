/**
 * 阿瓦隆房间交互策略：纯函数 policy 层（input → Instruction）。
 *
 * No side effects: no alerts, no navigation, no services, no hooks.
 * Orchestrators (hooks / screen) call these policies and execute the
 * returned instructions; presentational components only render them.
 */

import {
  type AvalonBallot,
  type AvalonEndReason,
  type AvalonPlay,
  type AvalonViewModel,
  isAvalonGoodRole,
} from '@game-judge/game-engine/games/avalon/public';

import { formatChineseNumeral } from '@/utils/formatChineseNumeral';

import { formatAvalonSeatName } from '../../model/avalonSeatName';

/** One decision per acting view for the task offer, seat picker, keys and board. */
export function resolveAvalonTask(view: AvalonViewModel | null) {
  if (view === null) return { phase: 'lobby', view } as const;
  const { phase } = view;
  switch (phase) {
    case 'nominate':
      return {
        phase,
        view,
        instruction: resolveNominateInstruction(view, view.mySeat),
        preselected: view.preselectedSeats !== null && view.preselectedSeats.length > 0,
      } as const;
    case 'vote':
      return {
        phase,
        view,
        instruction: resolveVoteInstruction(view),
        awaitingVote: view.mySeat !== null && view.pendingVoteSeats?.includes(view.mySeat) === true,
      } as const;
    case 'quest':
      return { phase, view, instruction: resolveQuestInstruction(view) } as const;
    case 'lady': {
      const instruction = resolveLadyInstruction(view);
      if (instruction.kind !== 'watching') return { phase, view, instruction } as const;
      const holder = formatAvalonSeatName(view, instruction.holderSeat);
      const message =
        instruction.targetSeat === null
          ? [holder, ' ', '正在查验']
          : [
              holder,
              ' ',
              '已选择查验',
              ' ',
              `${formatAvalonSeatName(view, instruction.targetSeat)}，`,
              '等待持有人确认结果',
            ];
      return { phase, view, instruction: { ...instruction, message } } as const;
    }
    case 'assassin':
      return { phase, view, instruction: resolveAssassinInstruction(view) } as const;
    case 'ended':
      return { phase, view, instruction: resolveEndedInstruction(view) } as const;
    default:
      return { phase, view } as const;
  }
}

export type AvalonTask = ReturnType<typeof resolveAvalonTask>;

export interface AvalonNominateInstruction {
  readonly isLeader: boolean;
  readonly leaderSeat: number;
  readonly requiredSize: number;
}

/**
 * Leader nomination gating.
 * @throws when the view model carries no nominate data (caller error, fail fast).
 */
export function resolveNominateInstruction(
  viewModel: AvalonViewModel,
  mySeat: number | null,
): AvalonNominateInstruction {
  const { leaderSeat, requiredSize } = viewModel;
  if (leaderSeat === null || requiredSize === null)
    throw new Error('[FAIL-FAST] Avalon nominate instruction without nominate data');
  return {
    isLeader: mySeat !== null && mySeat === leaderSeat,
    leaderSeat,
    requiredSize,
  };
}

export interface AvalonVoteCounts {
  readonly approve: number;
  readonly reject: number;
  readonly abstain: number;
}

export interface AvalonVoteInstruction {
  readonly canVote: boolean;
  readonly myBallot: AvalonBallot | null;
  /** 公投模式亮票后全员可见；暗投为 null（D7）。 */
  readonly ballots: Readonly<Record<number, AvalonBallot>> | null;
  readonly voteCounts: AvalonVoteCounts | null;
}

/** Voting card state: ballot input plus what the settlement panel may reveal. */
export function resolveVoteInstruction(viewModel: AvalonViewModel): AvalonVoteInstruction {
  return {
    canVote: viewModel.mySeat !== null,
    myBallot: viewModel.myBallot,
    ballots: viewModel.ballots,
    voteCounts: viewModel.voteCounts,
  };
}

export interface AvalonQuestInstruction {
  readonly isTeamMember: boolean;
  readonly myPlay: AvalonPlay | null;
  /** 好人只看到成功卡（D17）；坏人看到成功/失败两张；旁观者无卡。 */
  readonly availableCards: readonly AvalonPlay[];
}

/** Secret quest play: card visibility is cropped by the viewer's faction. */
export function resolveQuestInstruction(viewModel: AvalonViewModel): AvalonQuestInstruction {
  const myRole = viewModel.myRole;
  return {
    isTeamMember:
      viewModel.mySeat !== null &&
      viewModel.teamSeats !== null &&
      viewModel.teamSeats.includes(viewModel.mySeat),
    myPlay: viewModel.myPlay,
    availableCards:
      myRole === null
        ? []
        : isAvalonGoodRole(myRole)
          ? ['success']
          : (['success', 'fail'] as const),
  };
}

export type AvalonLadyInstruction =
  | { readonly kind: 'holderPick'; readonly eligibleSeats: readonly number[] }
  | { readonly kind: 'watching'; readonly holderSeat: number; readonly targetSeat: number | null }
  | {
      readonly kind: 'result';
      readonly targetSeat: number;
      readonly faction: 'good' | 'evil';
    };

/**
 * Lady-of-the-lake flow for this viewer. Inside the lady phase the phase
 * data drives pick / wait / confirm / watching; after the phase the last
 * check result (holder-only in the view model) resolves to `result`.
 * @throws when the view model carries neither lady data nor a check
 * result (caller error, fail fast).
 */
export function resolveLadyInstruction(viewModel: AvalonViewModel): AvalonLadyInstruction {
  const lady = viewModel.lady;
  if (lady === null) {
    const result = viewModel.ladyCheckResult;
    if (result === null)
      throw new Error('[FAIL-FAST] Avalon lady instruction without lady data or result');
    return { kind: 'result', targetSeat: result.targetSeat, faction: result.faction };
  }
  const mySeat = viewModel.mySeat;
  const isHolder = mySeat !== null && mySeat === lady.holderSeat;
  if (lady.canCheck && isHolder) {
    const eligibleSeats = viewModel.seats
      .map((seat) => seat.seat)
      .filter((seat) => seat !== lady.holderSeat && !lady.examinedSeats.includes(seat));
    return { kind: 'holderPick', eligibleSeats };
  }
  if (lady.targetSeat !== null && isHolder) {
    const result = viewModel.ladyCheckResult;
    if (result === null) throw new Error('[FAIL-FAST] Avalon holder has no lady result');
    return { kind: 'result', targetSeat: result.targetSeat, faction: result.faction };
  }
  return { kind: 'watching', holderSeat: lady.holderSeat, targetSeat: lady.targetSeat };
}

export type AvalonAssassinInstruction =
  { readonly kind: 'assassinPick' } | { readonly kind: 'evilWait' } | { readonly kind: 'goodWait' };

/** Assassination stage: only the assassin picks; everyone else waits (D11 不亮牌）. */
export function resolveAssassinInstruction(viewModel: AvalonViewModel): AvalonAssassinInstruction {
  if (viewModel.isAssassin) return { kind: 'assassinPick' };
  const myRole = viewModel.myRole;
  if (myRole !== null && !isAvalonGoodRole(myRole)) return { kind: 'evilWait' };
  return { kind: 'goodWait' };
}

/** 刺杀目标：除刺客自己外的任意座位（D14；指认坏人/奥伯伦也算刺错）。 */
export function eligibleStrikeTargets(viewModel: AvalonViewModel): readonly number[] {
  return viewModel.seats.map((seat) => seat.seat).filter((seat) => seat !== viewModel.mySeat);
}

export interface AvalonEndedInstruction {
  readonly winner: 'good' | 'evil';
  readonly reason: AvalonEndReason;
  readonly accusedSeat: number | null;
}

/**
 * Ended settlement content.
 * @throws when the view model carries no winner (caller error, fail fast).
 */
export function resolveEndedInstruction(viewModel: AvalonViewModel): AvalonEndedInstruction {
  if (viewModel.winner === null || viewModel.endReason === null)
    throw new Error('[FAIL-FAST] Avalon ended instruction without winner');
  return {
    winner: viewModel.winner,
    reason: viewModel.endReason,
    accusedSeat: viewModel.accusedSeat,
  };
}

/** 终局横幅文案（中文）。 */
export const AVALON_END_REASON_COPY: Readonly<
  Record<AvalonEndReason, { readonly title: string; readonly description: string }>
> = {
  threeFail: { title: '坏人获胜', description: '三个任务失败' },
  vetoLimitReached: { title: '坏人获胜', description: '单轮连续否决达到上限' },
  assassinationHit: { title: '坏人获胜', description: '刺客指认出了梅林' },
  assassinationMiss: { title: '好人获胜', description: '刺客未能找到梅林' },
  earlyAssassinationHit: { title: '坏人获胜', description: '提前刺杀命中梅林' },
  earlyAssassinationMiss: { title: '好人获胜', description: '提前刺杀失手' },
};

/** 第 N 轮文案。 */
export function formatAvalonRoundLabel(round: number): string {
  return `第 ${round} 轮`;
}

/**
 * 任务N文案（对局记录与摘要条口径，如「任务二」）。
 * @throws through formatChineseNumeral when the round has no Chinese numeral (caller error).
 */
export function formatAvalonQuestLabel(round: number): string {
  return `任务${formatChineseNumeral(round)}`;
}
