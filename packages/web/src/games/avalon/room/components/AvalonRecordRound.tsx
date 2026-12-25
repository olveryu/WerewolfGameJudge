/**
 * 阿瓦隆对局记录共享件：一轮记录（结论横幅 + 提案时间线 + 湖仙节）。
 *
 * 横幅状态由本件统一推导：已结算轮给成功 / 失败；否决终局轮给组队失败；
 * 终局时仍在记录里的未结算轮给“未完成（提前刺杀打断）”，不许再写成
 * “组队投票中”——6532 的任务三就是被这句误导成“进行中”。终局文案走
 * 记录口径（avalonRecordCopy），与本局复盘文档同源。
 */
import './AvalonRecord.css';

import type {
  AvalonBallot,
  AvalonRoundRecordView,
} from '@game-judge/game-engine/games/avalon/public';

import ballotArt from '@/assets/journal/ballot.webp';
import shield from '@/assets/journal/shield.webp';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { NestedHeadings, PlacedHeading } from '@/components/SectionHeading';
import { WholeTermsText } from '@/components/WholeTermsText';
import { formatPendingSeats } from '@/features/room/components/PendingSeatsRow';
import type { RoomRankingAvatar } from '@/features/room/model/rankingAvatar';
import type { ReviewParticipant, ReviewTransfer } from '@/features/room/review/types';
import { TESTIDS } from '@/testids';

import { avalonVoteFailImage, avalonVoteSuccessImage } from '../../assets/avalonVoteImages';
import {
  AVALON_INTERRUPTED_LABEL,
  AVALON_INTERRUPTED_NOTE,
  AVALON_QUEST_CARD_LABELS,
  AVALON_QUEST_RESULT_LABELS,
  AVALON_VETO_ENDED_LABEL,
  formatAvalonVetoEndedNote,
} from '../avalonRecordCopy';
import { formatAvalonQuestLabel } from '../policy/avalonInteractionPolicy';
import { AvalonRecordLakeSection } from './AvalonRecordLakeSection';
import { AvalonRecordProposal } from './AvalonRecordProposal';

function ballotLabel(ballot: AvalonBallot): string {
  return ballot === 'approve' ? '赞成' : '反对';
}

type BannerTone = 'success' | 'fail' | 'active';

function AvalonQuestBanner({
  record,
  ended,
}: {
  readonly record: AvalonRoundRecordView;
  readonly ended: boolean;
}) {
  const questLabel = formatAvalonQuestLabel(record.round);
  let illustration = ballotArt;
  let title = `${questLabel} · 组队投票中`;
  let subtitle =
    record.currentProposal !== null
      ? `第${record.proposals.length + 1}次提案进行中`
      : `第${record.proposals.length + 1}次提案组队中`;
  let tone: BannerTone = 'active';

  if (record.quest !== null) {
    const isSuccess = record.quest.result === 'success';
    illustration = isSuccess ? avalonVoteSuccessImage : avalonVoteFailImage;
    title = `${questLabel} · ${AVALON_QUEST_RESULT_LABELS[record.quest.result]}`;
    subtitle = '只公开总数，不公开出牌人';
    tone = isSuccess ? 'success' : 'fail';
  } else if (record.vetoEnded) {
    title = AVALON_VETO_ENDED_LABEL;
    subtitle = formatAvalonVetoEndedNote(record.proposals.length);
    tone = 'fail';
  } else if (ended) {
    // 否决终局轮已在上一分支处理；走到这里的终局未结算轮只能是被刺杀打断。
    illustration = shield;
    title = `${questLabel} · ${AVALON_INTERRUPTED_LABEL}`;
    subtitle = AVALON_INTERRUPTED_NOTE;
  } else if (record.questProgress !== null) {
    illustration = shield;
    title = `${questLabel} · 任务执行中`;
    subtitle = `已出牌 ${record.questProgress.playedCount}/${record.questProgress.teamSize}`;
  }

  return (
    <div
      className="avalon-round-banner"
      data-tone={tone}
      role="group"
      aria-label={title}
      data-testid={TESTIDS.avalonHistoryRoundBanner(record.round)}
    >
      <InkWash src={illustration} className="avalon-round-art" />
      <div className="avalon-round-banner-copy">
        <PlacedHeading className="avalon-round-banner-title">{title}</PlacedHeading>
        {record.quest !== null && (
          <strong className="avalon-quest-cards">
            {record.quest.successCount} 张{AVALON_QUEST_CARD_LABELS.success}，
            {record.quest.failCount} 张{AVALON_QUEST_CARD_LABELS.fail}
          </strong>
        )}
        <p className="avalon-round-banner-subtitle">{subtitle}</p>
        {record.questProgress !== null && record.questProgress.pendingSeats.length > 0 && (
          <p className="avalon-round-banner-subtitle">
            <WholeTermsText
              text={formatPendingSeats('未出牌', record.questProgress.pendingSeats)}
            />
          </p>
        )}
      </div>
    </div>
  );
}

/** 一轮记录：结论横幅在前，提案与表决时间线在后，湖仙节在末。 */
export function AvalonRecordRound({
  record,
  participant,
  avatarForSeat,
  completedLadyCheck,
  inProgressLadyHolderSeat,
  ended,
}: {
  readonly record: AvalonRoundRecordView;
  readonly participant: (seat: number) => ReviewParticipant;
  readonly avatarForSeat: (seat: number) => RoomRankingAvatar;
  readonly completedLadyCheck: ReviewTransfer | null;
  readonly inProgressLadyHolderSeat: number | null;
  readonly ended: boolean;
}) {
  const prefix = 'avalon-history';
  const currentProposal = record.currentProposal;
  return (
    <div className="avalon-round" data-testid={TESTIDS.avalonHistoryRound(record.round)}>
      <AvalonQuestBanner record={record} ended={ended} />
      <NestedHeadings>
        {(record.proposals.length > 0 || currentProposal !== null) && (
          <PlacedHeading className="avalon-round-section-title">
            <InkWash src={ballotArt} className="avalon-record-mark" />
            提案与表决
          </PlacedHeading>
        )}
        <div className="avalon-round-timeline" role="group" aria-label="提案与表决">
          {record.proposals.map((proposal, index) => (
            <AvalonRecordProposal
              key={`${record.round}-${index}`}
              participant={participant}
              avatarForSeat={avatarForSeat}
              proposal={proposal}
              index={index}
              testIdPrefix={`${prefix}-proposal-${record.round}-${index + 1}`}
            />
          ))}
          {currentProposal !== null && (
            <div
              className="avalon-current-proposal"
              data-testid={`${prefix}-current-proposal-${record.round}`}
            >
              <p className="avalon-current-proposal-header">
                <InkIcon name="time" className="avalon-current-proposal-icon" />
                <span>
                  第{record.proposals.length + 1}次提案 · 进行中（已投 {currentProposal.castCount}/
                  {currentProposal.totalCount}）
                </span>
              </p>
              {currentProposal.pendingSeats.length > 0 && (
                <p className="avalon-current-proposal-line">
                  <WholeTermsText
                    text={formatPendingSeats('未投票', currentProposal.pendingSeats)}
                  />
                </p>
              )}
              {currentProposal.myBallot !== null && (
                <p className="avalon-current-proposal-line">
                  你投了：{ballotLabel(currentProposal.myBallot)}
                </p>
              )}
            </div>
          )}
        </div>
        <AvalonRecordLakeSection
          afterRound={record.round}
          record={record}
          completed={completedLadyCheck}
          inProgressHolderSeat={inProgressLadyHolderSeat}
          ended={ended}
          testIdPrefix={`${prefix}-round-lake-${record.round}`}
        />
      </NestedHeadings>
    </div>
  );
}
