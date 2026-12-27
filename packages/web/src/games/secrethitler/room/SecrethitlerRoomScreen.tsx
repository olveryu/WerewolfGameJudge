/** 秘密希特勒房间：全程保留共享座位表，公共身份配置可折叠。 */
import './SecrethitlerRoomScreen.css';

import {
  getSecrethitlerOccupiedSeatCount,
  getSecrethitlerRoleCounts,
  type SecrethitlerPolicy,
  type SecrethitlerView,
  type SecrethitlerViewModel,
  selectSecrethitlerViewModel,
} from '@game-judge/game-engine/games/secrethitler/public';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { ActionArt } from '@/components/ActionArt';
import { DecisionDialog } from '@/components/DecisionDialog';
import { GameRules } from '@/components/GameRules';
import { PanelDialog } from '@/components/PanelDialog';
import { PlacedHeading } from '@/components/SectionHeading';
import { useOverlayContent } from '@/components/useOverlayContent';
import { BoardInfoContent } from '@/features/room/components/BoardInfoContent';
import {
  NO_INTRO_ACTIONS,
  ROLE_INTRO_TEST_IDS,
  RoleIntroDialog,
} from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { IntelVerdict } from '@/features/room/components/PrivateIntel';
import { RoomAudioResumeDialog } from '@/features/room/components/RoomAudioResumeDialog';
import { RoomBgmToggle } from '@/features/room/components/RoomBgmToggle';
import { RoomEntryBoundary } from '@/features/room/components/RoomEntryBoundary';
import { RoomGameSettings, RoomGameSummary } from '@/features/room/components/RoomGameSummary';
import {
  type RoomInformation,
  RoomInformationDialog,
} from '@/features/room/components/RoomInformationDialog';
import { RoomShell } from '@/features/room/components/RoomShell';
import { StageSettleRescue } from '@/features/room/components/StageSettleRescue';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import { usePickerLifetime } from '@/features/room/hooks/usePickerLifetime';
import { useMountedTasks } from '@/features/room/hooks/useRoomTasks';
import { useStageDeadline } from '@/features/room/hooks/useStageDeadline';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import {
  boardRevealProgress,
  type RoomBoardStatusModel,
} from '@/features/room/model/RoomBoardStatus';
import {
  buildGuideAction,
  ROOM_ROUND_DEALT,
  roomLobby,
} from '@/features/room/model/roomDirectoryActions';
import {
  requireSeatPlayer,
  type RoomSeatDataSource,
} from '@/features/room/model/RoomSeatDataSource';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import { exitRoomFlow } from '@/features/room/navigation/roomFlowNavigation';
import type { RoomReviewContribution } from '@/features/room/review/types';
import type { SecrethitlerAudioRuntime } from '@/games/secrethitler/audio/secrethitlerAudioRuntime';
import type { SecrethitlerRoomSession } from '@/games/secrethitler/model/SecrethitlerRoomSession';
import { TESTIDS } from '@/testids';

import {
  secrethitlerPolicyFascistImage,
  secrethitlerPolicyLiberalImage,
} from '../assets/secrethitlerPolicyImages';
import {
  secrethitlerVoteFailImage,
  secrethitlerVotePassImage,
} from '../assets/secrethitlerVoteImages';
import { PolicyPreview } from '../components/PolicyPreview';
import { SecrethitlerIdentityReveal } from '../components/SecrethitlerIdentityReveal';
import { toSecrethitlerRoleIntro } from '../components/SecrethitlerRoleCardAdapter';
import { SecrethitlerStatsPanel } from '../components/SecrethitlerStatsPanel';
import { SECRETHITLER_RULES, secrethitlerRoomRules } from '../rules';
import {
  type SecrethitlerRoomScreenState,
  useSecrethitlerRoomState,
} from './hooks/useSecrethitlerRoomState';
import { SECRETHITLER_ACTION_KEYS, secrethitlerActionScope } from './secrethitlerActionKeys';
import { SecrethitlerActionSheet } from './SecrethitlerActionSheet';
import { SecrethitlerMatchDetails } from './SecrethitlerHistory';
import {
  formatSecrethitlerVoteMode,
  SECRETHITLER_PHASE_LABELS,
  secrethitlerSeatLabel,
} from './secrethitlerPresentation';
import { getSecrethitlerViewingProgress } from './secrethitlerRoomAdapter';
import { getSecrethitlerLatestResult, liveGovernmentTracks } from './secrethitlerRoomTracks';

type SecrethitlerRoomScreenProps = GameRoomScreenProps<'secrethitler'> & {
  readonly session: SecrethitlerRoomSession;
  readonly audio: SecrethitlerAudioRuntime;
  /** 模块声明的本局复盘（defineClientGameModule 的 review）；房间只渲染这一份。 */
  readonly review: RoomReviewContribution<SecrethitlerView>;
};

/** 使用平台入场生命周期处理直链、加入与重连。 */
export function SecrethitlerRoomScreen(props: SecrethitlerRoomScreenProps) {
  const navigate = useNavigate();
  return (
    <RoomEntryBoundary
      room={props.room}
      session={props.session}
      onExit={() => exitRoomFlow(navigate)}
    >
      {(entryController) => (
        <SecrethitlerRoomContent {...props} entryController={entryController} />
      )}
    </RoomEntryBoundary>
  );
}

function SecrethitlerRoomContent(
  props: SecrethitlerRoomScreenProps & { readonly entryController: RoomEntryController },
) {
  const [information, setInformation] = useState<RoomInformation>(null);
  const screen = useSecrethitlerRoomState({ ...props, readingInformation: information !== null });
  const isLobby = screen.state.phase.kind === 'lobby';
  const isPreGame = isLobby || screen.state.phase.kind === 'viewing';
  const { historyVisible, showHistory } = screen;
  // The view model is derived on every render, so the record holds the opening, not the view.
  const history = useOverlayContent(historyVisible || null);
  // The action surface leaves showing the room state it showed, even when the room has moved on.
  const actionState = useOverlayContent(screen.actionModalOpen ? screen.state : null);
  useMountedTasks(
    screen.viewModel?.myInvestigation != null
      ? screen.shellModel.interactionTasks?.filter((task) => task.entry === 'result')
      : undefined,
  );
  const matchStatus =
    showHistory && screen.viewModel !== null
      ? buildSecrethitlerBoardStatus({
          source: screen.shellModel.seats.source,
          state: screen.state,
          view: screen.viewModel,
          actionMessage: screen.shellModel.playerActions.message,
          voteDialogOpen: screen.actionModalOpen,
        })
      : null;
  return (
    <RoomShell
      model={screen.shellModel}
      zoneInteraction={screen.zone.interaction}
      stepHeading={screen.zone.heading}
      seatHint={screen.zone.seatHint}
      phaseLabel={
        isLobby
          ? '待开局'
          : isPreGame
            ? '已发牌'
            : screen.state.phase.kind === 'night'
              ? '夜晚'
              : screen.state.phase.kind === 'ended'
                ? '本局结束'
                : '游戏进行中'
      }
      round={
        isLobby
          ? roomLobby({
              label: '分配角色',
              occupiedSeats: getSecrethitlerOccupiedSeatCount(screen.state),
            })
          : ROOM_ROUND_DEALT
      }
      directory={{
        main: [],
        guide: buildGuideAction({
          testID: TESTIDS.roomGuideButton('secrethitler'),
          onPress: () => setInformation('guide'),
        }),
        strategy: null,
        manual: [],
        openConfiguration: isPreGame ? null : () => setInformation('configuration'),
      }}
      content={{
        kind: 'seats',
        identityBoard: isPreGame
          ? { progress: isLobby ? null : getSecrethitlerViewingProgress(screen.state) }
          : null,
        boardStatus: matchStatus,
        statusIcon: screen.state.phase.kind === 'night' ? 'moon-outline' : 'time-outline',
        contextHeader: null,
        beforeSeatBoard: <>{isPreGame && <SecrethitlerBoardInfo state={screen.state} />}</>,
      }}
      leadingExtraActions={
        screen.isHost && screen.state.phase.kind === 'night' ? (
          <RoomBgmToggle bgm={screen.bgm} />
        ) : null
      }
      profileDetailsRenderer={(userId, onGamesPlayedChange) => (
        <SecrethitlerStatsPanel userId={userId} onGamesPlayedChange={onGamesPlayedChange} />
      )}
      gameOverlays={
        <>
          <RoomInformationDialog
            information={information}
            gameTitle="秘密希特勒"
            playerCount={screen.state.config.numberOfPlayers}
            guide={
              <GameRules
                doc={SECRETHITLER_RULES}
                placement="room"
                room={secrethitlerRoomRules(screen.state.config)}
              />
            }
            configuration={<SecrethitlerBoardInfo state={screen.state} embedded />}
            onClose={() => setInformation(null)}
          />
          {history.content !== null && screen.viewModel !== null && (
            <SecrethitlerHistoryDialog
              open={history.open}
              onExitComplete={history.onExitComplete}
              state={screen.state}
              view={screen.viewModel}
              mySeat={screen.mySeat}
              onClose={screen.closeHistory}
            />
          )}
          <RoomAudioResumeDialog
            recovery={screen.audioResume.recovery}
            showConfirmation={screen.audioResume.showConfirmation}
            visible={screen.audioResume.isDue}
            onContinue={screen.audioResume.continueGame}
          />
          <SecrethitlerIdentityReveal
            viewing={screen.roleViewing}
            identity={screen.viewModel?.myIdentity ?? null}
            seat={screen.effectiveSeat}
          />
          {actionState.content !== null && (
            <SecrethitlerActionSheet
              key={secrethitlerActionScope(actionState.content, screen.effectiveSeat)}
              open={actionState.open}
              onExitComplete={actionState.onExitComplete}
              screen={
                actionState.content === screen.state
                  ? screen
                  : {
                      ...screen,
                      state: actionState.content,
                      viewModel: selectSecrethitlerViewModel(
                        actionState.content,
                        screen.controlledSeat,
                      ),
                    }
              }
            />
          )}
          <SecrethitlerInvestigationResult screen={screen} seats={screen.shellModel.seats.source} />
          {screen.reviewOverlay}
          <SecrethitlerPublicResult screen={screen} />
        </>
      }
    />
  );
}

export function SecrethitlerPublicResult({
  screen,
}: {
  readonly screen: Pick<
    SecrethitlerRoomScreenState,
    'state' | 'viewModel' | 'effectiveSeat' | 'controlledSeat' | 'isHost' | 'submit'
  >;
}) {
  // The result leaves showing the settlement it showed when the room moves on.
  const isOpen = screen.state.phase.kind === 'publicResult' && screen.viewModel !== null;
  const heldState = useOverlayContent(isOpen ? screen.state : null);
  const heldView = useOverlayContent(isOpen ? screen.viewModel : null);
  const phase = (heldState.content ?? screen.state).phase;
  const { remainingSeconds, isOverdue } = useStageDeadline({
    deadlineAt: phase.kind === 'publicResult' ? phase.deadlineAt : null,
  });
  const view = heldView.content;
  if (phase.kind !== 'publicResult' || view === null) return null;
  const previous = phase.previousKind;
  const voteResult = view.publicVoteResult;
  if (previous === 'voting' && voteResult === null)
    throw new Error('Secret Hitler public vote result is missing from the view model');
  if (view.voteMode === 'public' && voteResult?.votes === null)
    throw new Error('Secret Hitler public ballots are missing from the view model');
  const retryKey = commandSubmitKey(SECRETHITLER_ACTION_KEYS.retrySettle, '重新推进', (actionKey) =>
    screen.submit('重新推进', { type: 'secrethitler.phase.retrySettle' }, { actionKey }),
  );
  const policyLabel = (policy: 'liberal' | 'fascist') =>
    policy === 'liberal' ? '自由派' : '法西斯';
  return (
    <DecisionDialog
      logName="SecrethitlerPublicResultDialog"
      open={heldState.open}
      onExitComplete={() => {
        heldState.onExitComplete();
        heldView.onExitComplete();
      }}
      title="公共结果"
      requireConfirmation
      onClose={() => undefined}
      testId={TESTIDS.secrethitlerPublicResultDialog}
      actions={{ kind: 'auto', reason: 'The result advances to the next stage on its countdown.' }}
    >
      {previous === 'voting' && voteResult !== null && (
        <>
          <img
            crossOrigin="anonymous"
            src={voteResult.passed ? secrethitlerVotePassImage : secrethitlerVoteFailImage}
            alt=""
            decoding="async"
            className="secrethitler-result-banner-image"
            data-testid={TESTIDS.secrethitlerSettledVoteBanner}
          />
          <p
            className="secrethitler-result-summary"
            data-testid={TESTIDS.secrethitlerVoteResultSummary}
          >
            政府{voteResult.passed ? '通过' : '未通过'}：赞成 {voteResult.yesCount}，反对{' '}
            {voteResult.noCount}
          </p>
          {view.voteMode === 'public' && voteResult.votes !== null && (
            <section className="secrethitler-vote-details">
              <PlacedHeading className="secrethitler-vote-details-title">投票明细</PlacedHeading>
              <ul role="list">
                {voteResult.votes.map(({ seat: voter, vote }) => (
                  <li key={voter} data-testid={TESTIDS.secrethitlerVoteResultRow(voter)}>
                    <span>{secrethitlerSeatLabel(view, voter)}</span>
                    <strong>{vote === 'ja' ? '赞成' : '反对'}</strong>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {previous === 'legislativeChancellor' && phase.policy !== null && (
        <>
          <PolicyResultImage policy={phase.policy} />
          <p className="secrethitler-result-summary">施行{policyLabel(phase.policy)}政策</p>
        </>
      )}
      {previous === 'vetoResponse' && (
        <p>
          总统<strong className="ink-focus">{phase.vetoApproved ? '同意' : '拒绝'}否决</strong>
        </p>
      )}
      {phase.chaosPolicy !== null && (
        <>
          <PolicyResultImage policy={phase.chaosPolicy} />
          <p
            className="secrethitler-result-summary"
            data-testid={TESTIDS.secrethitlerChaosResultSummary}
          >
            混乱：自动施行{policyLabel(phase.chaosPolicy)}政策
          </p>
        </>
      )}
      {remainingSeconds === null && <p>等待进入下一阶段…</p>}
      {remainingSeconds !== null && remainingSeconds > 0 && <p>{`${remainingSeconds} 秒后继续`}</p>}
      <StageSettleRescue
        remainingSeconds={remainingSeconds}
        isOverdue={isOverdue}
        isHost={screen.isHost}
        retryKey={retryKey}
        waitingLabel="等待进入下一阶段…"
      />
    </DecisionDialog>
  );
}

function PolicyResultImage({ policy }: { readonly policy: SecrethitlerPolicy }) {
  return (
    <img
      crossOrigin="anonymous"
      src={policy === 'liberal' ? secrethitlerPolicyLiberalImage : secrethitlerPolicyFascistImage}
      alt=""
      decoding="async"
      className="secrethitler-policy-result-image"
      data-testid={TESTIDS.secrethitlerPolicyResultImage}
    />
  );
}

/** Displays the pending result only to the investigating seat. */
export function SecrethitlerInvestigationResult({
  screen,
  seats,
}: {
  readonly seats: RoomSeatDataSource;
  readonly screen: Pick<
    SecrethitlerRoomScreenState,
    'state' | 'viewModel' | 'submit' | 'controlledSeat'
  >;
}) {
  // Acknowledging clears the result; the dialog leaves showing it.
  const live = screen.viewModel;
  const hasResult =
    live !== null && live.myInvestigation !== null && live.myInvestigation !== undefined;
  const shown = useOverlayContent(hasResult ? { ...screen, seats } : null);
  const { isCurrentPicker } = usePickerLifetime(
    hasResult ? secrethitlerActionScope(screen.state, live.mySeat) : null,
  );
  const view = shown.content?.viewModel;
  const result = view?.myInvestigation;
  if (!shown.content || !view || result === null || result === undefined) return null;
  const { actionId } = shown.content.state;
  const acknowledge = commandSubmitKey(
    SECRETHITLER_ACTION_KEYS.acknowledgeInvestigation,
    '确认调查结果',
    (actionKey) =>
      !isCurrentPicker()
        ? Promise.resolve(false)
        : screen.submit(
            '确认调查结果',
            { actionId, type: 'secrethitler.action.acknowledgeInvestigation' },
            { controlledSeat: screen.controlledSeat, actionKey },
          ),
  );
  return (
    <DecisionDialog
      logName="SecrethitlerInvestigationResultDialog"
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      title="私密调查结果"
      requireConfirmation
      onClose={null}
      testId={TESTIDS.secrethitlerInvestigationResultDialog}
      titleTestId={TESTIDS.secrethitlerInvestigationResultTitle}
      actions={{
        kind: 'keys',
        keys: {
          kind: 'confirm',
          size: 'md',
          confirm: {
            label: '知道了',
            submit: acknowledge,
            'data-testid': TESTIDS.secrethitlerInvestigationAcknowledge,
          },
        },
      }}
    >
      <div className="intel-caption">
        <ActionArt name="lens" />
        仅总统可见
      </div>
      <IntelVerdict
        testId={TESTIDS.secrethitlerInvestigationResultFaction}
        player={requireSeatPlayer(shown.content.seats, result.targetSeat)}
        subjectLabel={secrethitlerSeatLabel(view, result.targetSeat)}
        link="："
        verdict={{
          seat: result.targetSeat,
          label: result.faction === 'liberal' ? '自由派' : '法西斯阵营',
          tone: 'neutral',
        }}
      />
      <p className="ink-aside">只有你能查看阵营，调查不揭示具体身份。</p>
    </DecisionDialog>
  );
}

/** Public role composition shared by the lobby and configuration dialog. */
export function SecrethitlerBoardInfo({
  state,
  embedded = false,
}: {
  readonly state: SecrethitlerView;
  readonly embedded?: boolean;
}) {
  const [previewRole, setPreviewRole] = useState<string | null>(null);
  const rolePreview = useOverlayContent(previewRole);
  const counts = getSecrethitlerRoleCounts(state.config.numberOfPlayers);
  const settings = [
    { icon: 'ballot', label: '投票方式', value: formatSecrethitlerVoteMode(state.config.voteMode) },
  ] as const;
  const lineup = {
    sections: [
      {
        title: '自由派',
        tone: 'villager',
        items: [{ roleId: 'liberal', displayName: '自由派', count: counts.liberal }],
      },
      {
        title: '法西斯阵营',
        tone: 'wolf',
        items: [
          { roleId: 'fascist', displayName: '法西斯', count: counts.fascist },
          { roleId: 'hitler', displayName: '希特勒', count: counts.hitler },
        ],
      },
    ],
    onRolePress: setPreviewRole,
  } as const;
  return (
    <>
      {embedded ? (
        <>
          <PolicyPreview playerCount={state.config.numberOfPlayers} />
          <BoardInfoContent {...lineup} footer={null} />
          <RoomGameSettings settings={settings} />
        </>
      ) : (
        <RoomGameSummary
          lineup={lineup}
          title="秘密希特勒"
          playerCount={state.config.numberOfPlayers}
          settings={settings}
          collapsed={state.phase.kind === 'viewing'}
        />
      )}
      {rolePreview.content !== null && (
        <RoleIntroDialog
          open={rolePreview.open}
          onExitComplete={rolePreview.onExitComplete}
          intro={toSecrethitlerRoleIntro(rolePreview.content)}
          gameType="secrethitler"
          actions={NO_INTRO_ACTIONS}
          testIds={ROLE_INTRO_TEST_IDS}
          onClose={() => setPreviewRole(null)}
        />
      )}
    </>
  );
}

/** Public submission status and interactive policy tracks for the room's one status bar. */
export function buildSecrethitlerBoardStatus({
  state,
  source,
  view,
  actionMessage,
  voteDialogOpen = false,
}: {
  readonly state: SecrethitlerView;
  readonly view: SecrethitlerViewModel;
  readonly actionMessage: string | null;
  readonly source: RoomSeatDataSource;
  readonly voteDialogOpen?: boolean;
}): RoomBoardStatusModel {
  const phase = state.phase;
  const pending = view.pendingVoteSeats;
  if (phase.kind === 'voting' && pending === null)
    throw new Error('Secret Hitler voting view is missing submission progress');
  const isVoting = phase.kind === 'voting' && pending !== null && pending.length > 0;
  return {
    context:
      phase.kind === 'voting' ? (isVoting ? '政府投票中' : '政府投票') : getMatchSummary(state),
    message: phase.kind === 'voting' ? null : actionMessage,
    progress:
      phase.kind === 'voting' && pending !== null
        ? boardRevealProgress(
            {
              label: '已投',
              current: view.livingSeats.length - pending.length,
              total: view.livingSeats.length,
              unit: '票',
            },
            phase.deadlineAt,
            voteDialogOpen,
          )
        : null,
    pendingSeats:
      isVoting && pending !== null
        ? { kind: 'vote', seats: pending, eligibleCount: view.livingSeats.length }
        : null,
    icon: isVoting ? 'checkbox-outline' : 'time-outline',
    tracks: liveGovernmentTracks(state, view, source),
    footnote: getSecrethitlerLatestResult(state),
    footnoteTestId: TESTIDS.secrethitlerLatestResult,
  };
}

function getMatchSummary(state: SecrethitlerView): string {
  const phase = state.phase;
  return phase.kind === 'ended'
    ? `${phase.winner === 'liberal' ? '自由派' : '法西斯阵营'}获胜`
    : SECRETHITLER_PHASE_LABELS[phase.kind];
}

/** Match record dialog, using the same viewer-cropped details as the room. */
export function SecrethitlerHistoryDialog({
  open,
  onExitComplete,
  state,
  view,
  mySeat,
  onClose,
}: {
  readonly open: boolean;
  readonly onExitComplete: () => void;
  readonly state: SecrethitlerView;
  readonly view: SecrethitlerViewModel;
  readonly mySeat: number | null;
  readonly onClose: () => void;
}) {
  return (
    <PanelDialog
      height="expandable"
      unsavedChanges={null}
      open={open}
      onExitComplete={onExitComplete}
      title="对局记录"
      subtitle={getMatchSummary(state)}
      onClose={onClose}
      footer={null}
    >
      <SecrethitlerMatchDetails state={state} view={view} mySeat={mySeat} />
    </PanelDialog>
  );
}
