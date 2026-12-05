/**
 * 阿瓦隆湖仙查验结果弹窗：结果产生时向持有人自动弹出一次（按查验去重），
 * 手动关闭——结果不在公开历史中呈现，自动关可能让持有人错过。
 */
import './AvalonDialogs.css';

import { DecisionDialog } from '@/components/DecisionDialog';
import type { KeyPress } from '@/components/keyPress';
import { useOverlayContent } from '@/components/useOverlayContent';
import { TESTIDS } from '@/testids';

import { getAvalonCheckedFactionDisplayName } from '../../model/avalonRoleDisplay';

/** 查验结果弹窗：只有查验持有人能看到（viewModel 已按持有人裁剪）。 */
export function AvalonLadyResultModal({
  result,
  acknowledgeKey,
  requireConfirmation = false,
}: {
  /** The check shown; null closes the dialog. */
  readonly result: { readonly targetName: string; readonly faction: 'good' | 'evil' } | null;
  /** 「知道了」: acknowledges the check (a room command key); also what closing the dialog does. */
  readonly acknowledgeKey: KeyPress;
  readonly requireConfirmation?: boolean;
}) {
  const shown = useOverlayContent(result);
  if (shown.content === null) return null;
  const { targetName, faction } = shown.content;
  return (
    <DecisionDialog
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      onClose={acknowledgeKey.onClick}
      title="查验结果"
      testId={TESTIDS.avalonLadyResultModal}
      requireConfirmation={requireConfirmation}
      actions={{
        kind: 'keys',
        keys: {
          kind: 'confirm',
          size: 'lg',
          confirm: {
            label: '知道了',
            loading: acknowledgeKey.loading,
            disabled: acknowledgeKey.disabled,
            onPress: acknowledgeKey.onClick,
            'data-testid': TESTIDS.avalonLadyResultClose,
          },
        },
      }}
    >
      <p className="avalon-dialog-body" data-testid={TESTIDS.avalonLadyResultText}>
        {targetName} 是{getAvalonCheckedFactionDisplayName(faction)}人。
      </p>
      <p className="avalon-dialog-hint">查验结果只有你能看到，可在讨论中透露、隐瞒或误导。</p>
    </DecisionDialog>
  );
}
