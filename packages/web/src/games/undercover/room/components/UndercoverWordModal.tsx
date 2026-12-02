/**
 * 词卡弹窗：共享身份卡外观（与其他游戏身份卡统一）。
 *
 * 身份可见性规则（产品裁决）：
 * - 白板知道自己是白板：身份行显示"白板"，大字区显示"你是白板"。
 * - 卧底/平民不知道自己的身份：身份行只显示"?"，大字区显示分到的词。
 * 卡片恒为中立灰（neutral），不暗示阵营。
 * 组件只接收查看者有权看到的 card（服务端裁剪），card 为 null 即关闭，关闭时播退场。
 * 揭示动画走共享 RevealAnimationGate（身份查看协议）：锚点是服务端
 * confirmedSeats——本人尚未确认时首次打开才播，确认后（含回看）恒静态；
 * 动画候选池是种类计数（公开配置），
 * 不含座位归属，不泄密。
 */
import './UndercoverWordModal.css';

import type { UndercoverWordCard } from '@game-judge/game-engine/games/undercover/public';

import { RoleCardDialog } from '@/features/room/components/RoleCard';
import { RevealAnimationGate } from '@/features/room/components/RoleRevealEffects/RevealAnimationGate';
import type { RevealEffectType } from '@/features/room/components/RoleRevealEffects/types';
import { useRoleCardPresence } from '@/features/room/components/useRoleCardPresence';
import type { DescriptionField, RevealRoleData } from '@/features/room/model/RevealRoleData';
import { formatRoomSeat } from '@/features/room/model/RoomSeatDataSource';
import { TESTIDS } from '@/testids';

interface UndercoverWordModalProps {
  /** The viewer's card; null closes it. */
  readonly card: UndercoverWordCard | null;
  /** 卡片主人的装备揭示动画；接管机器人时为 null（D-1：动画归卡的主人）。 */
  readonly effectType: RevealEffectType | null;
  /** 服务端锚点：该座位尚未确认词卡时为 true（首次查看才播动画）。 */
  readonly shouldPlay: boolean;
  /** 动画候选池：种类计数展开（平民/卧底/白板），来自公开配置。 */
  readonly allRoles: readonly RevealRoleData[];
  /** 桌上未看牌数（已占座位数 − 已确认数）。 */
  readonly remainingCards: number;
  readonly isControlled: boolean;
  readonly shouldConfirm: boolean;
  readonly isSubmitting: boolean;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}

/** Shows the viewer's word card while `card` is set. */
export function UndercoverWordModal({
  card,
  effectType,
  shouldPlay,
  allRoles,
  remainingCards,
  isControlled,
  shouldConfirm,
  isSubmitting,
  onClose,
  onConfirm,
}: UndercoverWordModalProps) {
  const presence = useRoleCardPresence(card, effectType !== null && shouldPlay);
  const shown = presence.content;
  if (shown === null) return null;
  const isBlank = shown.kind === 'blank';
  const fields: DescriptionField[] = [
    { label: '身份', content: isBlank ? '白板' : '?' },
    ...(isControlled
      ? [{ label: '接管提示', content: `正在接管 ${shown.seat + 1} 号 · 机器人` }]
      : []),
  ];
  const role: RevealRoleData = {
    id: 'undercover-word',
    name: isBlank ? '你是白板' : shown.word,
    alignment: 'neutral',
    portrait: null,
    placeholderText: isBlank ? '白' : '?',
    factionName: `${formatRoomSeat(shown.seat)}词卡`,
    description: fields,
  };

  return (
    <RevealAnimationGate
      visible={presence.gateVisible}
      effectType={effectType}
      shouldPlay={shouldPlay}
      role={role}
      allRoles={allRoles}
      remainingCards={remainingCards}
      onPlayComplete={presence.onPlayComplete}
    >
      <RoleCardDialog
        open={presence.cardOpen}
        onExitComplete={presence.onExitComplete}
        role={role}
        onClose={shouldConfirm ? onConfirm : onClose}
        confirmLoading={isSubmitting}
        requireConfirmation
        testId={TESTIDS.undercoverWordModal}
        nameTestId={TESTIDS.undercoverWord}
        descriptionTitle="身份"
      />
    </RevealAnimationGate>
  );
}
