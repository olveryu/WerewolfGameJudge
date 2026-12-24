/**
 * 阿瓦隆房间：按权威阶段渲染大厅（座位表）、晚上、组队、投票、出牌、湖仙、刺杀与终局。
 */

import { avalonActionId } from '@game-judge/game-engine/games/avalon/public';
import {
  type AvalonState,
  getAvalonOccupiedSeatCount,
} from '@game-judge/game-engine/games/avalon/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';

import compass from '@/assets/journal/compass.svg';
import flag from '@/assets/journal/flag.svg';
import { IconButton } from '@/components/IconButton';
import { InkWash } from '@/components/InkWash';
import { useOverlayContent } from '@/components/useOverlayContent';
import {
  NO_INTRO_ACTIONS,
  ROLE_INTRO_TEST_IDS,
  RoleIntroDialog,
} from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { RoomAudioResumeDialog } from '@/features/room/components/RoomAudioResumeDialog';
import { RoomEntryBoundary } from '@/features/room/components/RoomEntryBoundary';
import { RoomGameSettings, RoomGameSummary } from '@/features/room/components/RoomGameSummary';
import {
  type RoomInformation,
  RoomInformationDialog,
} from '@/features/room/components/RoomInformationDialog';
import { RoomShell } from '@/features/room/components/RoomShell';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import type { RoomZoneInteraction } from '@/features/room/model/RoomActionZone';
import { boardRevealProgress } from '@/features/room/model/RoomBoardStatus';
import {
  buildGuideAction,
  ROOM_ROUND_DEALT,
  roomLobby,
} from '@/features/room/model/roomDirectoryActions';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import { exitRoomFlow } from '@/features/room/navigation/roomFlowNavigation';
import type { RoomReviewContribution } from '@/features/room/review/types';
import type { AvalonAudioRuntime } from '@/games/avalon/audio/AvalonAudioPlayer';
import { AvalonStatsPanel } from '@/games/avalon/components/AvalonStatsPanel';
import type { AvalonRoomSession } from '@/games/avalon/model/AvalonRoomSession';
import { TESTIDS } from '@/testids';
import IconMusicalNotes from '~icons/ion/musical-notes';
import IconPause from '~icons/ion/pause';

import { AvalonQuestPlan } from '../components/AvalonQuestPlan';
import { toAvalonRoleIntro } from '../components/AvalonRoleCardAdapter';
import { AvalonGuide } from '../screens/AvalonGuideScreen';
import { AVALON_ACTION_KEYS } from './avalonActionKeys';
import { buildAvalonBoardStatus } from './avalonBoardStatus';
import { formatAvalonVoteMode } from './avalonRecordCopy';
import { createAvalonCurrentStatus, createAvalonHistorySummary } from './avalonRoomAdapter';
import { buildAvalonRoomTracks } from './avalonRoomTracks';
import { createAvalonStatusContext } from './avalonStatusContext';
import { AvalonBoardInfoContent } from './components/AvalonBoardInfoContent';
import { AvalonHistoryOverlay } from './components/AvalonHistoryOverlay';
import { AvalonIdentityReveal } from './components/AvalonIdentityReveal';
import { AvalonLadyResultModal } from './components/AvalonLadyResultModal';
import { AvalonQuestModal } from './components/AvalonQuestModal';
import { AvalonQuestResultPanel } from './components/AvalonQuestResultPanel';
import { AvalonTeamPickModal } from './components/AvalonTeamPickModal';
import { AvalonVoteModal } from './components/AvalonVoteModal';
import { AvalonVoteResultPanel } from './components/AvalonVoteResultPanel';
import { useAvalonRoomState } from './hooks/useAvalonRoomState';
import type { AvalonStrikeConfirmation } from './hooks/useAvalonSeatPicking';
import { resolveQuestInstruction, resolveVoteInstruction } from './policy/avalonInteractionPolicy';

type AvalonRoomScreenProps = GameRoomScreenProps<'avalon'> & {
  readonly session: AvalonRoomSession;
  readonly review: RoomReviewContribution<AvalonState>;
  readonly audio: AvalonAudioRuntime;
};

/** 使用平台入场生命周期处理直链、加入与重连。 */
export function AvalonRoomScreen(props: AvalonRoomScreenProps) {
  const navigate = useNavigate();
  return (
    <RoomEntryBoundary
      room={props.room}
      session={props.session}
      onExit={() => exitRoomFlow(navigate)}
    >
      {(entryController) => <AvalonRoomContent {...props} entryController={entryController} />}
    </RoomEntryBoundary>
  );
}

function AvalonRoomContent(
  props: AvalonRoomScreenProps & { readonly entryController: RoomEntryController },
) {
  const screen = useAvalonRoomState(props);
  const actionId = avalonActionId(screen.state);
  const actionScope = `${actionId}:${screen.effectiveSeat}`;
  const rolePreview = useOverlayContent(screen.rolePreviewId);
  const config = screen.state.config;
  const isLobby = screen.state.phase.kind === 'lobby';
  const isPreGame = isLobby || screen.state.phase.kind === 'viewing';
  const viewModel = screen.viewModel;
  const { historyVisible } = screen;
  const history = useOverlayContent(historyVisible ? viewModel : null);
  const teamPick = useOverlayContent(
    viewModel !== null && viewModel.phase === 'nominate' ? screen.teamPickModal : null,
  );
  const [information, setInformation] = useState<RoomInformation>(null);
  const isReading = information !== null || historyVisible || screen.rolePreviewId !== null;
  const historySummary = createAvalonHistorySummary(screen.state);
  const currentStatus = createAvalonCurrentStatus(screen.state);
  const phase = screen.state.phase;
  // The one overdue-settle retry key, shared by the vote, quest and result dialogs.
  const retryKey = commandSubmitKey(AVALON_ACTION_KEYS.retrySettle, '重新推进', (actionKey) =>
    screen.submit('重新推进', { type: 'avalon.phase.retrySettle' }, { actionKey }),
  );
  const statusContext = createAvalonStatusContext(screen.state);
  // 底部摘要：投票/任务进行中显示未提交名单（与警长摘要同形）。
  const historyPendingSeats =
    viewModel === null
      ? null
      : viewModel.phase === 'vote'
        ? viewModel.pendingVoteSeats
        : viewModel.phase === 'quest'
          ? viewModel.pendingPlaySeats
          : null;
  const historyPendingLabel = viewModel?.phase === 'quest' ? '未出牌' : '未投票';
  const isVotePending = phase.kind === 'vote' && historyPendingSeats !== null;
  const isVoting = isVotePending && historyPendingSeats.length > 0;
  const isQuest = phase.kind === 'quest' && historyPendingSeats !== null;
  const historyStatus =
    historySummary === null || currentStatus === null || viewModel === null
      ? null
      : buildAvalonBoardStatus({
          tracks: buildAvalonRoomTracks(viewModel),
          latestResult:
            phase.kind !== 'ended' &&
            (screen.state.roundHistory.some((round) => round.proposals.length > 0) ||
              screen.state.questHistory.length > 0)
              ? historySummary
              : null,
          pendingSeats: historyPendingSeats,
          pendingLabel: historyPendingLabel,
          compact: {
            context:
              isVotePending && statusContext !== null
                ? `${statusContext}投票${isVoting ? '中' : ''}`
                : isQuest && statusContext !== null
                  ? `${statusContext} · 任务执行中`
                  : statusContext === null
                    ? currentStatus
                    : `${statusContext} · ${currentStatus}`,
            message:
              screen.shellModel.playerActions.message === currentStatus
                ? null
                : screen.shellModel.playerActions.message,
            progress: isVotePending
              ? boardRevealProgress(
                  `已投 ${getAvalonOccupiedSeatCount(screen.state) - historyPendingSeats.length}/${getAvalonOccupiedSeatCount(screen.state)}`,
                  phase.deadlineAt,
                  screen.voteModalOpen,
                )
              : isQuest
                ? boardRevealProgress(
                    `已出牌 ${phase.teamSeats.length - historyPendingSeats.length}/${phase.teamSeats.length}`,
                    phase.deadlineAt,
                    screen.questModalOpen,
                  )
                : null,
            isVoting,
          },
        });
  // 刺杀与湖仙查验的二次确认在行动区就地完成（见下方 seatPickInteraction）。
  // 选人模式（strikePickMode）住在 hook：行动区的「刺杀」键与此处共用。
  const { strikeConfirm, setStrikeConfirm, ladyCheckTarget, setLadyCheckTarget } =
    screen.seatPicking;
  const { setStrikePickMode } = screen;
  const closeStrike = () => {
    setStrikeConfirm(null);
    setStrikePickMode(false);
  };
  // The question stays up while its command runs (its key busy) and closes once the server has
  // answered; an undelivered command (presented by the submission) leaves it for a retry.
  const strikeKey = (confirmation: AvalonStrikeConfirmation) =>
    commandSubmitKey(
      AVALON_ACTION_KEYS.strike(confirmation.mode),
      confirmation.mode === 'accuse' ? '指认' : '提前刺杀',
      (actionKey) =>
        screen
          .submit(
            confirmation.mode === 'accuse' ? '指认' : '提前刺杀',
            confirmation.mode === 'accuse'
              ? { actionId, type: 'avalon.assassin.accuse', seat: confirmation.seat }
              : { actionId, type: 'avalon.assassin.earlyStrike', seat: confirmation.seat },
            {
              controlledSeat: screen.controlledSeat,
              actionKey,
              transportFailure: 'toastAndRethrow',
            },
          )
          .then(closeStrike, () => {
            // Undelivered: already presented and logged; the question stays for a retry.
          }),
    );
  const ladyCheckKey = (seat: number) =>
    commandSubmitKey(AVALON_ACTION_KEYS.ladyCheck, '查验', (actionKey) =>
      screen
        .submit(
          '查验',
          { actionId, type: 'avalon.lady.check', seat },
          { controlledSeat: screen.controlledSeat, actionKey, transportFailure: 'toastAndRethrow' },
        )
        .then(
          () => setLadyCheckTarget(null),
          () => {
            // Undelivered: already presented and logged; the question stays for a retry.
          },
        ),
    );
  const seatPickInteraction: RoomZoneInteraction | null =
    strikeConfirm !== null
      ? {
          kind: 'confirm',
          // The endgame strike, the lady and the early strike are not night steps.
          illustration: { drawing: 'sword' },
          portrait: null,
          context: strikeConfirm.mode === 'earlyStrike' ? '提前刺杀' : '刺杀',
          title:
            strikeConfirm.mode === 'earlyStrike'
              ? `提前刺杀${formatSeat(strikeConfirm.seat)}？`
              : `指认${formatSeat(strikeConfirm.seat)}为梅林？`,
          body: strikeConfirm.mode === 'earlyStrike' ? '刺错则好人直接获胜。' : null,
          tone: strikeConfirm.mode === 'earlyStrike' ? 'danger' : 'default',
          confirmLabel: strikeConfirm.mode === 'earlyStrike' ? '确认刺杀' : '确认指认',
          confirmKey: { submit: strikeKey(strikeConfirm) },
          onCancel: closeStrike,
        }
      : ladyCheckTarget !== null
        ? {
            kind: 'confirm',
            portrait: null,
            context: '湖中仙女',
            illustration: { drawing: 'lake' },
            title: `查验${formatSeat(ladyCheckTarget)}？`,
            body: null,
            tone: 'default',
            confirmLabel: '确认查验',
            confirmKey: { submit: ladyCheckKey(ladyCheckTarget) },
            onCancel: () => setLadyCheckTarget(null),
          }
        : screen.strikePickMode
          ? {
              kind: 'selecting',
              portrait: null,
              context: '提前刺杀',
              illustration: { drawing: 'sword' },
              title: '点座位选择刺杀目标',
              confirmLabel: '确认刺杀',
              canConfirm: false,
              onConfirm: () => undefined,
              onCancel: () => setStrikePickMode(false),
            }
          : null;
  // 结果确认是权威阶段，重连也必须显示，直到全员确认。
  const voteResult = viewModel?.lastVoteResult ?? null;
  // 投票/出牌弹窗：每轮自动弹一次（按轮次键去重），关后不重弹，底部按钮可重开。
  // 开关状态住在 hook（screen.setVoteModalOpen 等），与底部动作区共用。
  const { setVoteModalOpen, setQuestModalOpen } = screen;
  const voteAutoKeyRef = useRef<string | null>(null);
  const voteRoundKey = actionScope;
  useEffect(() => {
    if (viewModel === null || viewModel.phase !== 'vote') {
      setVoteModalOpen(false);
      voteAutoKeyRef.current = null;
      return;
    }
    if (isReading || !resolveVoteInstruction(viewModel).canVote) return;
    if (voteAutoKeyRef.current !== voteRoundKey) {
      voteAutoKeyRef.current = voteRoundKey;
      setVoteModalOpen(true);
    }
  }, [viewModel, voteRoundKey, setVoteModalOpen, isReading]);
  const questAutoKeyRef = useRef<string | null>(null);
  const questRoundKey = actionScope;
  useEffect(() => {
    if (viewModel === null || viewModel.phase !== 'quest') {
      setQuestModalOpen(false);
      questAutoKeyRef.current = null;
      return;
    }
    if (!resolveQuestInstruction(viewModel).isTeamMember) {
      setQuestModalOpen(false);
      return;
    }
    if (isReading) return;
    if (questAutoKeyRef.current !== questRoundKey) {
      questAutoKeyRef.current = questRoundKey;
      setQuestModalOpen(true);
    }
  }, [viewModel, questRoundKey, setQuestModalOpen, isReading]);
  const questResultEntry =
    viewModel?.phase === 'questResult' ? viewModel.questHistory.at(-1) : undefined;
  // 座位盘选人：提名（组队者点选切换服务端草稿）/ 湖仙（持有人点选→二次确认）/ 刺杀
  // （刺客点选→二次确认）/ 提前刺杀（选人模式开启时点选→二次确认，优先于阶段点选）。
  // 湖仙结果只在持有人尚未确认时显示，重连后仍能恢复。
  const ladyResult = viewModel?.ladyCheckResult ?? null;
  const ladyResultNeedsConfirmation =
    viewModel?.phase === 'lady' && viewModel.lady?.needsAcknowledge === true;
  const showLadyResult = ladyResult !== null && ladyResultNeedsConfirmation && !isReading;
  // 晚上阶段：座位盘保持可见（对齐狼人杀），确认信息走弹窗。
  // 全程座位盘保持可见；阶段交互按落点总规则分布（盘上点选 / 弹窗 / 底部
  // 动作区），座位盘下方不放任何阶段 UI——与全平台各家一致。
  const isNight = viewModel !== null && viewModel.phase === 'night';
  const settings = [
    { label: '投票方式', value: formatAvalonVoteMode(config.voteMode) },
    { label: '最多组队', value: `${config.vetoLimit} 次` },
  ];
  const board = (
    <AvalonBoardInfoContent
      playerCount={config.numberOfPlayers}
      onRolePress={screen.setRolePreviewId}
    />
  );
  const gameConfiguration = (
    <RoomGameSummary
      title="阿瓦隆"
      illustration={
        <>
          <InkWash src={flag} />
          <InkWash src={compass} className="ink-landscape" />
        </>
      }
      playerCount={config.numberOfPlayers}
      settings={settings}
      collapsed={screen.state.phase.kind === 'viewing'}
    >
      {board}
    </RoomGameSummary>
  );
  return (
    <RoomShell
      model={screen.shellModel}
      phaseLabel={
        isLobby
          ? '待开局'
          : isPreGame
            ? '已发牌'
            : screen.state.phase.kind === 'night'
              ? '夜晚'
              : (statusContext ?? '游戏进行中')
      }
      round={
        isLobby
          ? roomLobby({
              label: '分配角色',
              occupiedSeats: getAvalonOccupiedSeatCount(screen.state),
            })
          : ROOM_ROUND_DEALT
      }
      zoneInteraction={screen.nightZone.interaction ?? seatPickInteraction}
      stepHeading={
        screen.nightZone.heading ??
        (screen.seatPicking.seatHint === null
          ? null
          : viewModel?.phase === 'lady'
            ? { portrait: null, title: '湖中仙女', illustration: { drawing: 'lake' } }
            : { portrait: null, title: '刺杀', illustration: { drawing: 'sword' } })
      }
      seatHint={screen.nightZone.seatHint ?? screen.seatPicking.seatHint}
      directory={{
        main: [],
        guide: buildGuideAction({
          testID: TESTIDS.roomGuideButton('avalon'),
          onPress: () => setInformation('guide'),
        }),
        strategy: null,
        manual: [],
        openConfiguration:
          !isPreGame && viewModel !== null ? () => setInformation('configuration') : null,
      }}
      content={
        isLobby || viewModel === null
          ? {
              kind: 'seats',
              contextHeader: null,
              beforeSeatBoard: gameConfiguration,
            }
          : {
              kind: 'seats',
              boardStatus: historyStatus,
              contextHeader: null,
              beforeSeatBoard: <>{isPreGame && gameConfiguration}</>,
            }
      }
      leadingExtraActions={
        screen.isHost && isNight ? (
          <IconButton
            active={screen.bgm.isBgmPlaying}
            label={screen.bgm.isBgmPlaying ? '暂停音乐' : '播放音乐'}
            icon={
              screen.bgm.isBgmPlaying ? <IconPause aria-hidden /> : <IconMusicalNotes aria-hidden />
            }
            onClick={screen.bgm.isBgmPlaying ? screen.bgm.stopBgm : screen.bgm.playBgm}
            data-testid={TESTIDS.bgmToggleButton}
          />
        ) : null
      }
      profileDetailsRenderer={(userId, onGamesPlayedChange) => (
        <AvalonStatsPanel userId={userId} onGamesPlayedChange={onGamesPlayedChange} />
      )}
      gameOverlays={
        <>
          <RoomInformationDialog
            information={information}
            gameTitle="阿瓦隆"
            playerCount={config.numberOfPlayers}
            guide={<AvalonGuide parentPath={null} config={config} />}
            configuration={
              <>
                <AvalonQuestPlan playerCount={config.numberOfPlayers} />
                {board}
                <RoomGameSettings settings={settings} />
              </>
            }
            onClose={() => setInformation(null)}
          />
          {viewModel === null ? null : (
            <>
              {history.content !== null && (
                <AvalonHistoryOverlay
                  open={history.open}
                  onExitComplete={history.onExitComplete}
                  viewModel={history.content}
                  onClose={screen.closeHistory}
                />
              )}
              <AvalonVoteModal
                key={`vote:${actionScope}`}
                viewModel={screen.voteModalOpen && viewModel.phase === 'vote' ? viewModel : null}
                deadlineAt={phase.kind === 'vote' ? phase.deadlineAt : null}
                isHost={screen.isHost}
                voteKey={(vote) =>
                  commandSubmitKey(AVALON_ACTION_KEYS.vote(vote), '投票', (actionKey) =>
                    screen.submit(
                      '投票',
                      { actionId, type: 'avalon.team.vote', vote },
                      { controlledSeat: screen.controlledSeat, actionKey },
                    ),
                  )
                }
                retryKey={retryKey}
                onClose={() => setVoteModalOpen(false)}
              />
              {teamPick.content !== null ? (
                <AvalonTeamPickModal
                  key={`team:${actionScope}:${teamPick.content}:${screen.teamPickOpening}`}
                  open={teamPick.open}
                  onExitComplete={teamPick.onExitComplete}
                  viewModel={viewModel}
                  kind={teamPick.content}
                  confirmKey={screen.teamPickKey}
                  onClose={() => screen.setTeamPickModal(null)}
                />
              ) : null}
              <AvalonQuestModal
                key={`quest:${actionScope}`}
                viewModel={screen.questModalOpen && viewModel.phase === 'quest' ? viewModel : null}
                deadlineAt={phase.kind === 'quest' ? phase.deadlineAt : null}
                isHost={screen.isHost}
                playKey={(play) =>
                  commandSubmitKey(AVALON_ACTION_KEYS.questPlay(play), '出牌', (actionKey) =>
                    screen.submit(
                      '出牌',
                      { actionId, type: 'avalon.quest.play', play },
                      { controlledSeat: screen.controlledSeat, actionKey },
                    ),
                  )
                }
                retryKey={retryKey}
                onClose={() => setQuestModalOpen(false)}
              />
              <AvalonLadyResultModal
                key={`lady:${actionScope}`}
                result={
                  showLadyResult && ladyResult !== null
                    ? {
                        targetSeat: ladyResult.targetSeat,
                        seats: screen.shellModel.seats.source,
                        faction: ladyResult.faction,
                      }
                    : null
                }
                acknowledgeKey={commandSubmitKey(
                  AVALON_ACTION_KEYS.ladyAcknowledge,
                  '确认查验结果',
                  (actionKey) =>
                    screen.submit(
                      '确认查验结果',
                      { actionId, type: 'avalon.lady.acknowledge' },
                      { controlledSeat: screen.controlledSeat, actionKey },
                    ),
                )}
              />
            </>
          )}
          {screen.reviewOverlay}
          <RoomAudioResumeDialog
            recovery={screen.audioResume.recovery}
            visible={screen.audioResume.isDue}
            onContinue={screen.audioResume.continueGame}
          />
          <AvalonIdentityReveal
            viewing={screen.roleViewing}
            roleId={viewModel?.myRole ?? null}
            seat={screen.effectiveSeat}
          />
          {rolePreview.content !== null && (
            <RoleIntroDialog
              open={rolePreview.open}
              onExitComplete={rolePreview.onExitComplete}
              intro={toAvalonRoleIntro(rolePreview.content)}
              gameType="avalon"
              actions={NO_INTRO_ACTIONS}
              testIds={ROLE_INTRO_TEST_IDS}
              onClose={() => screen.setRolePreviewId(null)}
            />
          )}
          <AvalonVoteResultPanel
            result={
              viewModel !== null &&
              phase.kind === 'voteResult' &&
              voteResult !== null &&
              !screen.voteModalOpen
                ? voteResult
                : null
            }
            seats={viewModel === null ? [] : viewModel.seats}
            remainingSeconds={screen.phaseRemainingSeconds}
            isOverdue={screen.isOverdue}
            isHost={screen.isHost}
            retryKey={retryKey}
          />
          <AvalonQuestResultPanel
            playerCount={config.numberOfPlayers}
            entry={
              viewModel !== null &&
              phase.kind === 'questResult' &&
              questResultEntry !== undefined &&
              !screen.questModalOpen
                ? questResultEntry
                : null
            }
            remainingSeconds={screen.phaseRemainingSeconds}
            isOverdue={screen.isOverdue}
            isHost={screen.isHost}
            retryKey={retryKey}
          />
        </>
      }
    />
  );
}
