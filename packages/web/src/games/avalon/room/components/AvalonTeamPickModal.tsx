/**
 * 阿瓦隆组队选人弹窗：组队阶段的唯一选人入口（板子点选已停用）。
 * 从底部弹起的 bottom sheet：名单多选、满员才能确认，确认即提交——
 * 预选 modal 确认后记预选锁定记录，最终 modal 打开时预选那套已勾好、
 * 只改差量。选人过程是 modal 本地状态，取消不留痕；确认后由调用方
 * 先同步草稿再发预选 / 提交，服务端回声才是全房可见的阵容。
 */
import type { AvalonViewModel } from '@game-judge/game-engine/games/avalon/public';

import flag from '@/assets/journal/flag.svg';
import type { SubmitKey } from '@/components/keyPress';
import { RoomPlayerPickSheet } from '@/features/room/components/RoomPlayerPickList';
import { publicSeatPortrait } from '@/features/room/model/RoomBoardStatus';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import { TESTIDS } from '@/testids';

import { formatAvalonSeatName } from '../../model/avalonSeatName';

export type AvalonTeamPickKind = 'preselect' | 'final';

/** 组队选人弹窗：名单多选、满员确认；确认键是房间提交键，在途时读房间组的外观。 */
export function AvalonTeamPickModal({
  open,
  onExitComplete,
  viewModel,
  seatSource,
  kind,
  confirmKey,
  onClose,
}: {
  readonly open: boolean;
  /** After the exit has played (`useOverlayContent`). */
  readonly onExitComplete?: () => void;
  readonly viewModel: AvalonViewModel;
  readonly seatSource: RoomSeatDataSource;
  readonly kind: AvalonTeamPickKind;
  /** The confirm key for this picker's kind and the picked seats; the sheet closes as it runs. */
  readonly confirmKey: (kind: AvalonTeamPickKind, seats: readonly number[]) => SubmitKey;
  readonly onClose: () => void;
}) {
  const requiredSize = viewModel.requiredSize ?? 0;
  const preselected = viewModel.preselectedSeats ?? [];
  const isFinalAttempt = viewModel.rejectStreak >= viewModel.vetoLimit - 1;
  const title = kind === 'preselect' ? '预选队伍' : '最终队伍';
  const hint =
    kind === 'preselect'
      ? '确认后预选即锁定、全房可见；随后可调整最终队伍，预选记录不动。'
      : isFinalAttempt
        ? '这是最后一次组队，提交后自动通过，不再投票。'
        : `提交后进入投票，无法再改；第 ${viewModel.vetoLimit} 次组队将自动通过。`;

  return (
    <RoomPlayerPickSheet
      open={open}
      onExitComplete={onExitComplete}
      title={title}
      titleIllustration={flag}
      hint={hint}
      mode={{ kind: 'exact', size: requiredSize }}
      initialSelection={kind === 'final' ? preselected : []}
      players={viewModel.seats.map(({ seat, displayName }) => ({
        seat,
        displayName,
        tagIllustration: flag,
        label: formatAvalonSeatName(viewModel, seat),
        portrait: publicSeatPortrait(seatSource, seat),
        tag: seat === viewModel.leaderSeat ? '队长' : null,
        isPreselected: kind === 'final' && preselected.includes(seat),
        disabledReason: null,
      }))}
      confirmLabel={
        kind === 'preselect' ? '确认预选' : isFinalAttempt ? '确认并自动通过' : '确认提交'
      }
      confirmKey={(seats) => confirmKey(kind, seats)}
      onClose={onClose}
      testIds={{
        modal: TESTIDS.avalonTeamPickModal,
        count: TESTIDS.avalonTeamPickCount,
        row: TESTIDS.avalonTeamPickRow,
        cancel: TESTIDS.avalonTeamPickCancel,
        confirm: TESTIDS.avalonTeamPickConfirm,
      }}
    />
  );
}
