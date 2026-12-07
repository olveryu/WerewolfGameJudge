/**
 * 阿瓦隆对局记录：分轮 tab 固定在面板标题下（PanelDialogTabBar，不随正文滚动），正文先是
 * 比分、配置与任务轨道，再是该轮的结论横幅、提案与表决时间线，湖仙节在每轮末。
 * 只用座位号，不显示玩家名。
 *
 * 公投记个人票，暗投只记数量；任务出牌人不揭晓；未结算提案只露进度
 * 与本人的一票；湖仙只写“查验了谁”，结果不进记录。浮层手动开关，
 * 不自动消失，终局保留。轨道 / 轮次 / 提案 / 湖仙四件是共享件，
 * 本文件只留浮层壳（头、tab、滚动、关闭）与数据投影。
 * 调用方受控打开（useOverlayContent）：每次打开都是新实例，默认 tab 回到当前轮。
 */
import './AvalonRecord.css';
import '@/features/room/components/RoomRecord.css';

import {
  type AvalonViewModel,
  isAvalonPlayerCount,
} from '@game-judge/game-engine/games/avalon/public';
import { useState } from 'react';

import { Button } from '@/components/Button';
import { PanelDialog, PanelDialogTabBar } from '@/components/PanelDialog';
import { TabPanel, Tabs } from '@/components/Tabs';
import { TESTIDS } from '@/testids';

import { formatAvalonQuestSizes, formatAvalonVoteMode } from '../avalonRecordCopy';
import { formatAvalonQuestLabel } from '../policy/avalonInteractionPolicy';
import { AvalonRecordRound } from './AvalonRecordRound';
import { AvalonRecordTrack } from './AvalonRecordTrack';

/** 对局记录浮层：tab 只含已开始轮次，默认当前轮；只渲染权威记录投影。 */
export function AvalonHistoryOverlay({
  open,
  onExitComplete,
  viewModel,
  onClose,
}: {
  readonly open: boolean;
  /** After the exit has played (`useOverlayContent`). */
  readonly onExitComplete?: () => void;
  readonly viewModel: AvalonViewModel;
  readonly onClose: () => void;
}) {
  const rounds = viewModel.roundHistory;
  const ended = viewModel.phase === 'ended';
  const [selectedRound, setSelectedRound] = useState<number | null>(null);
  const active =
    rounds.find((record) => record.round === selectedRound) ?? rounds[rounds.length - 1];
  const latestRecord = rounds[rounds.length - 1];
  // 终局后没有“当前轮”：未结算轮是被打断的，不是进行中的。
  const currentRound =
    ended || latestRecord === undefined || latestRecord.quest !== null || latestRecord.vetoEnded
      ? undefined
      : latestRecord.round;
  const successCount = viewModel.questResults.filter((result) => result === 'success').length;
  const failCount = viewModel.questResults.filter((result) => result === 'fail').length;
  const questSizes = isAvalonPlayerCount(viewModel.playerCount)
    ? formatAvalonQuestSizes(viewModel.playerCount)
    : null;
  // 湖仙进行中只属于最后已结算轮的下一节：lady 阶段发生在该轮结算后。
  const latestSettledRound = rounds.filter((record) => record.quest !== null).at(-1)?.round;
  return (
    <PanelDialog
      height="expandable"
      unsavedChanges={null}
      open={open}
      onExitComplete={onExitComplete}
      title="对局记录"
      onClose={onClose}
      testId={TESTIDS.avalonHistoryOverlay}
      footer={
        <Button
          variant="secondary"
          size="lg"
          onClick={onClose}
          data-testid={TESTIDS.avalonHistoryClose}
        >
          关闭
        </Button>
      }
    >
      <div className="room-record-sheet">
        <div className="avalon-history-header">
          <p
            className="avalon-history-score"
            aria-label={`成功 ${successCount} · 失败 ${failCount}`}
          >
            成功 <span className="avalon-history-score-success">{successCount}</span> · 失败{' '}
            <span className="avalon-history-score-fail">{failCount}</span>
          </p>
        </div>
        <p className="avalon-history-config">
          投票{formatAvalonVoteMode(viewModel.voteMode)} · 最多组队 {viewModel.vetoLimit} 次
          {questSizes !== null ? ` · 任务人数 ${questSizes}` : ''}
        </p>
        <AvalonRecordTrack
          rounds={rounds}
          questResults={viewModel.questResults}
          currentRound={currentRound}
          activeRound={active?.round}
          ended={ended}
        />
        {active === undefined ? (
          <p className="room-record-empty">暂无对局记录。</p>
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
                  completedLadyCheck={
                    viewModel.ladyHistory.find((record) => record.afterRound === active.round) ??
                    null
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
      </div>
    </PanelDialog>
  );
}
