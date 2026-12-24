/**
 * 阿瓦隆湖仙查验结果弹窗：结果产生时向持有人自动弹出一次（按查验去重），
 * 手动关闭——结果不在公开历史中呈现，自动关可能让持有人错过。
 */
import './AvalonDialogs.css';

import { ActionArt } from '@/components/ActionArt';
import { DecisionDialog } from '@/components/DecisionDialog';
import type { SubmitKey } from '@/components/keyPress';
import { useOverlayContent } from '@/components/useOverlayContent';
import { IntelVerdict } from '@/features/room/components/PrivateIntel';
import {
  requireSeatPlayer,
  type RoomSeatDataSource,
} from '@/features/room/model/RoomSeatDataSource';
import { TESTIDS } from '@/testids';

import { getAvalonCheckedFactionDisplayName } from '../../model/avalonRoleDisplay';

/** 查验结果弹窗：只有查验持有人能看到（viewModel 已按持有人裁剪）。 */
export function AvalonLadyResultModal({
  result,
  acknowledgeKey,
}: {
  /** The check shown; null closes the dialog. */
  readonly result: {
    readonly seats: RoomSeatDataSource;
    readonly targetSeat: number;
    readonly faction: 'good' | 'evil';
  } | null;
  /** 「知道了」: acknowledges the check (a room submit key), the dialog's only way out. */
  readonly acknowledgeKey: SubmitKey;
}) {
  const shown = useOverlayContent(result);
  if (shown.content === null) return null;
  const { seats, targetSeat, faction } = shown.content;
  const player = requireSeatPlayer(seats, targetSeat);
  return (
    <DecisionDialog
      logName="AvalonLadyResultModal"
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      onClose={null}
      title="查验结果"
      testId={TESTIDS.avalonLadyResultModal}
      requireConfirmation
      actions={{
        kind: 'keys',
        keys: {
          kind: 'confirm',
          size: 'lg',
          confirm: {
            label: '知道了',
            submit: acknowledgeKey,
            'data-testid': TESTIDS.avalonLadyResultClose,
          },
        },
      }}
    >
      <div className="intel-caption">
        <ActionArt name="lake" />
        湖中仙女
      </div>
      <IntelVerdict
        player={player}
        subjectLabel={`${targetSeat + 1} 号 · ${player.displayName}`}
        link=" 是"
        punctuation="。"
        testId={TESTIDS.avalonLadyResultText}
        verdict={{
          seat: targetSeat,
          label: `${getAvalonCheckedFactionDisplayName(faction)}人`,
          tone: faction === 'good' ? 'positive' : 'negative',
        }}
      />
      <p className="intel-notice">
        令牌交给 <strong className="ink-focus">{targetSeat + 1} 号</strong>。
      </p>
      <p className="ink-aside">查验结果只有你能看到，可在讨论中透露、隐瞒或误导。</p>
    </DecisionDialog>
  );
}
