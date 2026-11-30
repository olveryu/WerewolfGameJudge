/**
 * 阿瓦隆对局中的座位盘点选：提前刺杀选人模式（优先、独占）→ 湖仙持有人查验 →
 * 刺客指认，三份 useSeatPicking 配置合成一个 handleSeatTap，供共享座位点按
 * 处理器的 inGameAction 消费。资格集由 avalonInteractionPolicy 产出，点选只
 * 产出待二次确认的目标（刺杀确认 / 湖仙查验确认），确认在行动区就地完成，命令由 Screen 发出。
 */

import type { AvalonViewModel } from '@game-judge/game-engine/games/avalon/public';
import { type Dispatch, type SetStateAction, useState } from 'react';

import { useSeatPicking } from '@/features/room/hooks/useSeatPicking';
import { showNoticeToast } from '@/utils/alertPresets';

import {
  eligibleStrikeTargets,
  resolveAssassinInstruction,
  resolveLadyInstruction,
} from '../policy/avalonInteractionPolicy';

/** A strike the assassin picked and has yet to confirm. */
export interface AvalonStrikeConfirmation {
  readonly seat: number;
  readonly mode: 'accuse' | 'earlyStrike';
}

const SEAT_UNAVAILABLE_TITLE = '暂不可选';
const SELF_SEAT_REASON = '不能选择自己';
const FORMER_LADY_REASON = '已当过湖仙';

export interface AvalonSeatPicking {
  /** 刺杀二次确认（指认 / 提前刺杀）；null 为关闭。 */
  readonly strikeConfirm: AvalonStrikeConfirmation | null;
  readonly setStrikeConfirm: Dispatch<SetStateAction<AvalonStrikeConfirmation | null>>;
  /** 湖仙查验二次确认目标；null 为关闭。 */
  readonly ladyCheckTarget: number | null;
  readonly setLadyCheckTarget: Dispatch<SetStateAction<number | null>>;
  /** 必须选人的阶段（湖仙查验、刺客指认）给行动区的座位提示；其余为 null。 */
  readonly seatHint: string | null;
  /** 返回 true 表示本次点按已被点选消费。 */
  readonly handleSeatTap: (seat: number) => boolean;
}

export function useAvalonSeatPicking({
  viewModel,
  strikePickMode,
  setStrikePickMode,
}: {
  readonly viewModel: AvalonViewModel | null;
  readonly strikePickMode: boolean;
  readonly setStrikePickMode: Dispatch<SetStateAction<boolean>>;
}): AvalonSeatPicking {
  const [strikeConfirm, setStrikeConfirm] = useState<AvalonStrikeConfirmation | null>(null);
  const [ladyCheckTarget, setLadyCheckTarget] = useState<number | null>(null);
  // 离开湖仙阶段 / 失去提前刺杀资格时，渲染期即清掉过期的选人状态。
  if (viewModel?.phase !== 'lady' && ladyCheckTarget !== null) setLadyCheckTarget(null);
  if ((viewModel === null || !viewModel.canEarlyStrike) && strikePickMode) {
    setStrikePickMode(false);
  }

  const ladyInstruction =
    viewModel !== null && viewModel.phase === 'lady' ? resolveLadyInstruction(viewModel) : null;
  const assassinInstruction =
    viewModel !== null && viewModel.phase === 'assassin'
      ? resolveAssassinInstruction(viewModel)
      : null;
  const strikePickActive = strikePickMode && viewModel !== null && viewModel.canEarlyStrike;
  const strikePicking = useSeatPicking({
    active: strikePickActive,
    mode: 'trigger',
    eligibleSeats: viewModel === null ? [] : eligibleStrikeTargets(viewModel),
    storage: { kind: 'local' },
    onPick: (seat) => {
      setStrikePickMode(false);
      setStrikeConfirm({ seat, mode: 'earlyStrike' });
    },
  });
  const ladyPicking = useSeatPicking({
    active: ladyInstruction?.kind === 'holderPick',
    mode: 'trigger',
    eligibleSeats: ladyInstruction?.kind === 'holderPick' ? ladyInstruction.eligibleSeats : [],
    storage: { kind: 'local' },
    onPick: setLadyCheckTarget,
  });
  const assassinPicking = useSeatPicking({
    active: assassinInstruction?.kind === 'assassinPick',
    mode: 'trigger',
    eligibleSeats: viewModel === null ? [] : eligibleStrikeTargets(viewModel),
    storage: { kind: 'local' },
    onPick: (seat) => setStrikeConfirm({ seat, mode: 'accuse' }),
  });
  const unavailableReason = (seat: number): string | null => {
    if (viewModel === null) return null;
    if (strikePickActive || assassinInstruction?.kind === 'assassinPick') {
      return seat === viewModel.mySeat ? SELF_SEAT_REASON : null;
    }
    if (ladyInstruction?.kind === 'holderPick') {
      return ladyInstruction.eligibleSeats.includes(seat) ? null : FORMER_LADY_REASON;
    }
    return null;
  };
  const handleSeatTap = (seat: number): boolean => {
    if (viewModel === null) return false;
    const reason = unavailableReason(seat);
    if (reason !== null) {
      showNoticeToast(SEAT_UNAVAILABLE_TITLE, reason);
      return true;
    }
    // 提前刺杀选人模式独占点按；其余按湖仙 → 刺杀指认逐个尝试消费。
    if (strikePickActive) return strikePicking.handleSeatTap(seat);
    return ladyPicking.handleSeatTap(seat) || assassinPicking.handleSeatTap(seat);
  };
  return {
    strikeConfirm,
    setStrikeConfirm,
    ladyCheckTarget,
    setLadyCheckTarget,
    seatHint:
      ladyInstruction?.kind === 'holderPick'
        ? '点座位查验'
        : assassinInstruction?.kind === 'assassinPick'
          ? '点座位指认梅林'
          : null,
    handleSeatTap,
  };
}
