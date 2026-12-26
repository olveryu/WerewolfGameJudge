/**
 * 阿瓦隆对局记录：分轮 tab 固定在面板标题下（PanelDialogTabBar，不随正文滚动），正文先是
 * 任务轨道，再是该轮的结论横幅、提案与表决时间线，湖仙节在每轮末。
 * 提案只用座位号；已交接的湖仙另显示公开头像和昵称。
 *
 * 公投记个人票，暗投只记数量；任务出牌人不揭晓；未结算提案只露阶段
 * 与本人的一票；湖仙只写“查验了谁”，结果不进记录。浮层手动开关，
 * 不自动消失，终局保留。轨道 / 轮次 / 提案 / 湖仙四件是共享件，
 * 本文件只留浮层壳（头、tab、滚动、关闭）与数据投影。
 * 调用方受控打开（useOverlayContent）：每次打开都是新实例，默认 tab 回到当前轮。
 */
import './AvalonRecord.css';
import '@/features/room/components/RoomRecord.css';

import {
  type AvalonViewModel,
  isAvalonEvilRole,
  isAvalonPlayerCount,
} from '@game-judge/game-engine/games/avalon/public';
import { useState } from 'react';

import { InkIcon } from '@/components/InkIcon';
import { PanelDialog, PanelDialogTabBar } from '@/components/PanelDialog';
import { TabPanel, Tabs } from '@/components/Tabs';
import { JournalTrail } from '@/features/room/components/JournalRows';
import { toRankingAvatar } from '@/features/room/model/rankingAvatar';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import { TESTIDS } from '@/testids';

import { AvalonQuestPlan } from '../../components/AvalonQuestPlan';
import { avalonLadyTransfer, avalonRecordTrail, formatAvalonVoteMode } from '../avalonRecordCopy';
import { formatAvalonQuestLabel } from '../policy/avalonInteractionPolicy';
import { AvalonRecordRound } from './AvalonRecordRound';

/** 对局记录浮层：tab 只含已开始轮次，默认当前轮；只渲染权威记录投影。 */
export function AvalonHistoryOverlay({
  open,
  onExitComplete,
  viewModel,
  seatSource,
  onClose,
}: {
  readonly open: boolean;
  /** After the exit has played (`useOverlayContent`). */
  readonly onExitComplete?: () => void;
  readonly viewModel: AvalonViewModel;
  readonly seatSource: RoomSeatDataSource;
  readonly onClose: () => void;
}) {
  const rounds = viewModel.roundHistory;
  const ended = viewModel.phase === 'ended';
  const [selectedRound, setSelectedRound] = useState<number | null>(null);
  const active =
    rounds.find((record) => record.round === selectedRound) ?? rounds[rounds.length - 1];
  const successCount = viewModel.questResults.filter((result) => result === 'success').length;
  const failCount = viewModel.questResults.filter((result) => result === 'fail').length;
  if (!isAvalonPlayerCount(viewModel.playerCount)) {
    throw new Error(`Unsupported Avalon player count: ${viewModel.playerCount}`);
  }
  // 湖仙进行中只属于最后已结算轮的下一节：lady 阶段发生在该轮结算后。
  const latestSettledRound = rounds.filter((record) => record.quest !== null).at(-1)?.round;
  const avatarForSeat = (seat: number) => toRankingAvatar(seatSource, seat, 'avalon');
  const check = viewModel.ladyHistory.find((item) => item.afterRound === active?.round);
  return (
    <PanelDialog
      height="full"
      unsavedChanges={null}
      open={open}
      onExitComplete={onExitComplete}
      title="对局记录"
      onClose={onClose}
      testId={TESTIDS.avalonHistoryOverlay}
      footer={null}
    >
      <div className="room-record-sheet avalon-history">
        <JournalTrail
          items={avalonRecordTrail(viewModel)}
          activeIndex={(active?.round ?? 0) - 1}
          testId="avalon-history-track"
        />
        {active === undefined ? (
          <p className="room-record-empty">
            <InkIcon name="book" className="ink-empty-mark" />
            暂无对局记录。
          </p>
        ) : (
          <Tabs
            value={String(active.round)}
            onValueChange={(value) => setSelectedRound(Number(value))}
          >
            <PanelDialogTabBar
              label="轮次"
              variant="segmented"
              items={rounds.map((record) => ({
                value: String(record.round),
                label: formatAvalonQuestLabel(record.round),
                testId: TESTIDS.avalonHistoryTab(record.round),
              }))}
            />
            <TabPanel value={String(active.round)}>
              <div className="avalon-history-round">
                <AvalonRecordRound
                  key={active.round}
                  record={active}
                  avatarForSeat={avatarForSeat}
                  participant={(seat) => {
                    const role = ended && viewModel.seats.find((item) => item.seat === seat)?.role;
                    return {
                      seat,
                      tone: !role ? 'neutral' : isAvalonEvilRole(role) ? 'evil' : 'good',
                    };
                  }}
                  completedLadyCheck={
                    check ? avalonLadyTransfer(check, viewModel.seats, avatarForSeat, null) : null
                  }
                  inProgressLadyHolderSeat={
                    viewModel.lady !== null && latestSettledRound === active.round
                      ? viewModel.lady.holderSeat
                      : null
                  }
                  ended={ended}
                />
              </div>
            </TabPanel>
          </Tabs>
        )}
        <div className="avalon-history-header">
          <p>
            成功 {successCount} · 失败 {failCount}
          </p>
          <p>
            投票{formatAvalonVoteMode(viewModel.voteMode)} · 最多组队 {viewModel.vetoLimit} 次
          </p>
          <AvalonQuestPlan playerCount={viewModel.playerCount} showToken={false} />
        </div>
      </div>
    </PanelDialog>
  );
}
