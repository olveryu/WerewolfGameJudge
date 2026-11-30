/**
 * 湖仙查验二次确认：持有人在座位盘点选目标后弹出，确认才提交查验。
 */

import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import { ALERT_TEST_IDS, AlertDialog } from '@/components/AlertDialog';
import { useOverlayContent } from '@/components/useOverlayContent';

/** 查验目标二次确认弹窗；目标为空时不渲染。 */
export function AvalonLadyCheckConfirmModal({
  targetSeat,
  onConfirm,
  onClose,
}: {
  readonly targetSeat: number | null;
  readonly onConfirm: () => void;
  readonly onClose: () => void;
}) {
  const shown = useOverlayContent(targetSeat);
  if (shown.content === null) return null;
  return (
    <AlertDialog
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      title={`查验${formatSeat(shown.content)}？`}
      buttons={[
        { text: '取消', style: 'cancel', onPress: onClose },
        { text: '确定', style: 'default', onPress: onConfirm },
      ]}
      onDismiss={onClose}
      testIds={ALERT_TEST_IDS}
    />
  );
}
