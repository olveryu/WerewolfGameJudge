/**
 * WerewolfRoomScreen — RoomEntryBoundary → useWerewolfRoomState → RoomShell plus the Werewolf
 * overlays (identity card, the shared review, review access grants, sheriff details, MVP, bottom
 * card, board nominations, strategy).
 *
 * The screen owns only screen-local toggles (skill preview, strategy sheet, nomination list);
 * every room fact comes from the state hook.
 */
import './WerewolfRoomScreen.css';

import {
  findMatchingPresetName,
  GameStatus,
  isValidRoleId,
  type PresetName,
  type RoleId,
  type WerewolfView,
} from '@game-judge/game-engine/games/werewolf/public';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import forest from '@/assets/game-art/werewolf.webp';
import ballot from '@/assets/journal/ballot.webp';
import sheriffBadge from '@/assets/journal/sheriff.svg';
import morning from '@/assets/journal/sunset.webp';
import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { PanelDialog } from '@/components/PanelDialog';
import { PickerSheet } from '@/components/PickerSheet';
import { useOverlayContent } from '@/components/useOverlayContent';
import { BoardInfoContent } from '@/features/room/components/BoardInfoContent';
import { RoomAudioResumeDialog } from '@/features/room/components/RoomAudioResumeDialog';
import { RoomEntryBoundary } from '@/features/room/components/RoomEntryBoundary';
import { RoomGameSettings, RoomGameSummary } from '@/features/room/components/RoomGameSummary';
import { RoomShell } from '@/features/room/components/RoomShell';
import { StageSettleRescue } from '@/features/room/components/StageSettleRescue';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import {
  buildGuideAction,
  buildStrategyAction,
  ROOM_ROUND_DEALT,
  roomLobby,
} from '@/features/room/model/roomDirectoryActions';
import { formatRoomGameTitle } from '@/features/room/model/RoomGameSetting';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import { exitRoomFlow } from '@/features/room/navigation/roomFlowNavigation';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { StepCardPicker } from '@/features/room/steps/StepCardPicker';
import type { WerewolfAudioRuntime } from '@/games/werewolf/audio/WerewolfAudioPlayer';
import { BoardStrategyModal } from '@/games/werewolf/components/BoardStrategy/BoardStrategyModal';
import { NotepadDialog } from '@/games/werewolf/components/NotepadDialog';
import { RoleCardSimple } from '@/games/werewolf/components/RoleCardSimple';
import { WerewolfProfileDetails } from '@/games/werewolf/components/WerewolfProfileDetails';
import type { WerewolfRoomSession } from '@/games/werewolf/model/WerewolfRoomSession';
import { ConfigScreen } from '@/games/werewolf/screens/ConfigScreen/ConfigScreen';
import { WerewolfEncyclopedia } from '@/games/werewolf/screens/EncyclopediaScreen/EncyclopediaScreen';
import { TESTIDS } from '@/testids';

import { createWerewolfBoardInfoSections } from '../boardRoles';
import { getWerewolfPublicSettings } from '../rules';
import { werewolfPhaseLabel } from '../werewolfPhaseLabels';
import { BoardNominationModal } from './components/BoardNominationList';
import { MvpSelectionModal } from './components/MvpSelectionModal';
import { ShareReviewModal } from './components/ShareReviewModal';
import {
  SheriffElectionDialog,
  SheriffElectionResultDialog,
} from './components/SheriffElectionDetailsSurfaces';
import { SheriffVoteDialog } from './components/SheriffVoteDialog';
import { WerewolfIdentityReveal } from './components/WerewolfIdentityReveal';
import { buildSheriffElectionBoardStatus } from './day/sheriffElectionBoardStatus';
import { useWerewolfRoomState } from './hooks/useWerewolfRoomState';
import { deriveWerewolfSeatCounts, isWerewolfSetup } from './werewolfRoomAdapter';

const renderProfileDetails = (
  statsUserId: string,
  onGamesPlayedChange: (gamesPlayed: number | null) => void,
) => <WerewolfProfileDetails userId={statsUserId} onGamesPlayedChange={onGamesPlayedChange} />;

type WerewolfRoomScreenProps = GameRoomScreenProps<'werewolf'> & {
  readonly session: WerewolfRoomSession;
  /** The module's declared review (defineClientGameModule `review`); the room renders only it. */
  readonly review: RoomReviewContribution<WerewolfView>;
  readonly audio: WerewolfAudioRuntime;
};

/** The shared entry lifecycle handles direct links, joining and reconnects. */
export function WerewolfRoomScreen(props: WerewolfRoomScreenProps) {
  const navigate = useNavigate();
  return (
    <RoomEntryBoundary
      room={props.room}
      session={props.session}
      onExit={() => exitRoomFlow(navigate)}
    >
      {(entryController) => <WerewolfRoomContent {...props} entryController={entryController} />}
    </RoomEntryBoundary>
  );
}

function WerewolfRoomContent(
  props: WerewolfRoomScreenProps & { readonly entryController: RoomEntryController },
) {
  const [skillPreviewRoleId, setSkillPreviewRoleId] = useState<RoleId | null>(null);
  const [strategyBoardName, setStrategyBoardName] = useState<PresetName | null>(null);
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [isNotepadOpen, setIsNotepadOpen] = useState(false);
  const [isConfigurationOpen, setIsConfigurationOpen] = useState(false);
  const [isNominationListOpen, setIsNominationListOpen] = useState(false);
  const [nominationEditorTitle, setNominationEditorTitle] = useState<string | null>(null);
  const configuration = useOverlayContent(isConfigurationOpen || null);
  const nominationEditor = useOverlayContent(nominationEditorTitle);
  const nominationList = useOverlayContent(isNominationListOpen || null);
  const notepad = useOverlayContent(isNotepadOpen || null);
  const isReadingRoomInformation =
    skillPreviewRoleId !== null ||
    strategyBoardName !== null ||
    isGuideOpen ||
    isNotepadOpen ||
    isConfigurationOpen ||
    isNominationListOpen ||
    nominationEditorTitle !== null;
  const {
    state,
    viewModel,
    shellModel,
    roomCode,
    roomId,
    userId,
    isHost,
    remainingSeconds,
    voteDeadlineAt,
    isOverdue,
    bgm,
    roleCard,
    audioResume,
    night,
    nightStatusLine,
    sheriffElectionPanel,
    isSheriffDetailsVisible,
    closeSheriffDetails,
    isSheriffVoteVisible,
    closeSheriffVote,
    mvpSelection,
    closeMvpSelection,
    retrySettleKey,
    lastNightLookup,
    reviewAccess,
    boardNominations,
  } = useWerewolfRoomState(props, isReadingRoomInformation);
  const reviewGrant = useOverlayContent(reviewAccess.isGrantVisible || null);
  const lookup = useOverlayContent(lastNightLookup.open || null);
  const status = state.status;
  const publicAnnouncements =
    status === GameStatus.Day || status === GameStatus.Ended
      ? state.display.announcements.filter(
          (announcement) => announcement.timing === 'beforeSheriff',
        )
      : [];

  // ── Screen-local toggles ──
  const openSkillPreview = (roleId: string) => {
    if (!isValidRoleId(roleId)) throw new Error(`[FAIL-FAST] Invalid role ID: ${roleId}`);
    setSkillPreviewRoleId(roleId);
  };
  const canOpenNotepad = status === GameStatus.Day || status === GameStatus.Ended;
  const isSetup = isWerewolfSetup(status);

  const nominations = state.boardNominations ?? {};
  const nominationCount = Object.keys(nominations).length;
  const hasMyNomination = userId in nominations;
  const nominationLabel = hasMyNomination ? '修改建议' : '我来建议';
  // Only the exact preset has a strategy; a custom board shows none rather than a near preset's.
  const matchedStrategyName = findMatchingPresetName(state.templateRoles);

  const seatCount = viewModel.template.numberOfPlayers;
  const useConfigurationDialog =
    status === GameStatus.Ongoing || status === GameStatus.Day || status === GameStatus.Ended;
  const boardSections = createWerewolfBoardInfoSections(state.templateRoles);
  const settings = getWerewolfPublicSettings(state);
  const skillPreview = (
    <RoleCardSimple
      visible={skillPreviewRoleId !== null}
      roleId={skillPreviewRoleId}
      onClose={() => setSkillPreviewRoleId(null)}
      showRealIdentity
      variant={null}
      board={null}
    />
  );
  const phaseLabel = werewolfPhaseLabel(state);
  const step = viewModel.step;
  const hostTask = shellModel.hostManagement?.task;
  const judgeMessage =
    status === GameStatus.Ready && state.rules?.isPlagueMode && hostTask?.kind === 'message'
      ? hostTask.text
      : null;
  const viewing = status === GameStatus.Assigned || status === GameStatus.Ready;
  const seatStatus =
    status === GameStatus.Ongoing && night.progress
      ? {
          context: phaseLabel,
          message: `${step?.isActor ? '' : '等待'}${night.progress.label}行动`,
          progress: nightStatusLine,
          pendingSeats: null,
          icon: null,
          tracks: [],
          footnote: null,
        }
      : null;
  // 竞选存在于白天及其后的终局；有竞选时它就是唯一状态条的内容。
  const sheriffBoardStatus =
    sheriffElectionPanel === null
      ? null
      : buildSheriffElectionBoardStatus(sheriffElectionPanel, isHost, isSheriffVoteVisible);
  const hasSheriffVoteTimer =
    sheriffElectionPanel !== null &&
    sheriffElectionPanel.view.voteProgress !== null &&
    sheriffElectionPanel.deadlineAt !== null;

  return (
    <RoomShell
      model={
        judgeMessage && shellModel.hostManagement
          ? {
              ...shellModel,
              hostManagement: { ...shellModel.hostManagement, task: null },
              playerActions: { ...shellModel.playerActions, message: judgeMessage },
            }
          : shellModel
      }
      zoneInteraction={night.interaction}
      seatHint={night.seatHint}
      stepHeading={night.heading}
      phaseLabel={judgeMessage ? '已发牌 · 真人法官' : phaseLabel}
      round={
        isSetup
          ? roomLobby({ label: '分配角色', occupiedSeats: viewModel.seats.length })
          : ROOM_ROUND_DEALT
      }
      directory={{
        main: isSetup
          ? [
              {
                key: 'nomination-editor',
                label: nominationLabel,
                category: 'resource',
                icon: 'create-outline',
                opensDialog: true,
                press: { kind: 'open', onPress: () => setNominationEditorTitle(nominationLabel) },
              },
              ...(nominationCount === 0
                ? []
                : [
                    {
                      key: 'nomination-list',
                      label: `查看建议 (${nominationCount})`,
                      testID: TESTIDS.boardNominationListButton,
                      category: 'resource' as const,
                      icon: 'eye-outline' as const,
                      opensDialog: true,
                      press: {
                        kind: 'open' as const,
                        onPress: () => setIsNominationListOpen(true),
                      },
                    },
                  ]),
            ]
          : [],
        guide: buildGuideAction({
          testID: TESTIDS.roomEncyclopediaButton,
          onPress: () => setIsGuideOpen(true),
        }),
        strategy:
          matchedStrategyName === null
            ? null
            : buildStrategyAction({ onPress: () => setStrategyBoardName(matchedStrategyName) }),
        manual: [
          ...(canOpenNotepad
            ? [
                {
                  key: 'notepad',
                  label: '笔记',
                  category: 'resource' as const,
                  icon: 'document-text-outline' as const,
                  testID: TESTIDS.werewolfNotepadButton,
                  opensDialog: true,
                  press: { kind: 'open' as const, onPress: () => setIsNotepadOpen(true) },
                },
              ]
            : []),
        ],
        openConfiguration: useConfigurationDialog ? () => setIsConfigurationOpen(true) : null,
      }}
      content={{
        kind: 'seats',
        identityBoard:
          isSetup || viewing
            ? {
                progress:
                  viewing && !judgeMessage ? deriveWerewolfSeatCounts(state, viewModel) : null,
                isJudge: isHost && state.rules?.isPlagueMode === true,
              }
            : null,
        boardStatus: sheriffBoardStatus ?? seatStatus,
        statusScene:
          status === GameStatus.Ongoing
            ? { light: 'night', landscape: forest, gesture: 'moon' }
            : canOpenNotepad
              ? {
                  light: 'dawn',
                  landscape: morning,
                  emblem: sheriffElectionPanel?.view.voteProgress
                    ? ballot
                    : sheriffBoardStatus
                      ? sheriffBadge
                      : undefined,
                }
              : undefined,
        stepDeadlineAt: voteDeadlineAt,
        statusNotices: publicAnnouncements.map((announcement) => ({
          key: announcement.key,
          text: announcement.message,
        })),
        statusIcon:
          status === GameStatus.Ongoing || canOpenNotepad || viewing ? undefined : 'time-outline',
        contextHeader:
          sheriffElectionPanel === null && remainingSeconds === null ? null : (
            <StageSettleRescue
              remainingSeconds={remainingSeconds}
              isOverdue={isOverdue}
              isHost={isHost}
              retryKey={retrySettleKey}
              waitingLabel={voteDeadlineAt !== null || hasSheriffVoteTimer ? null : '等待推进…'}
            />
          ),
        beforeSeatBoard: (
          <>
            {!useConfigurationDialog && (
              <RoomGameSummary
                title="狼人杀"
                lineup={{ sections: boardSections, onRolePress: openSkillPreview }}
                playerCount={seatCount}
                settings={settings}
                collapsed={viewing}
              />
            )}
          </>
        ),
      }}
      leadingExtraActions={
        isHost &&
        status === GameStatus.Ongoing && (
          <IconButton
            active={bgm.isBgmPlaying}
            label={bgm.isBgmPlaying ? '暂停音乐' : '播放音乐'}
            icon={bgm.isBgmPlaying ? <InkIcon name="pause" /> : <InkIcon name="treble" />}
            onClick={bgm.isBgmPlaying ? bgm.stopBgm : bgm.playBgm}
            data-testid={TESTIDS.bgmToggleButton}
          />
        )
      }
      profileDetailsRenderer={renderProfileDetails}
      gameOverlays={
        <>
          <MvpSelectionModal
            viewerUserId={userId}
            selection={mvpSelection}
            onClose={closeMvpSelection}
          />
          <SheriffElectionDialog
            model={isSheriffDetailsVisible ? sheriffElectionPanel : null}
            onClose={closeSheriffDetails}
          />
          <SheriffVoteDialog
            source={shellModel.seats.source}
            model={isSheriffVoteVisible ? sheriffElectionPanel : null}
            onClose={closeSheriffVote}
          />

          <RoomAudioResumeDialog
            entryDrawing="moon"
            recovery={audioResume.recovery}
            showConfirmation={audioResume.showConfirmation}
            visible={audioResume.isDue}
            onContinue={audioResume.continueGame}
          />

          <WerewolfIdentityReveal
            viewing={roleCard.viewing}
            roleId={roleCard.roleId}
            seat={roleCard.seat}
            seerLabelMap={state.seerLabelMap}
          />

          {configuration.content !== null && (
            <PanelDialog
              open={configuration.open}
              onExitComplete={configuration.onExitComplete}
              title="本局配置"
              onClose={() => setIsConfigurationOpen(false)}
              height="expandable"
              unsavedChanges={null}
              footer={null}
            >
              <div className="werewolf-board-cover">
                <InkWash src={forest} className="werewolf-dawn-scene" />
                <small>{formatRoomGameTitle('狼人杀', seatCount)}</small>
                <strong>
                  {boardSections
                    .filter(({ items }) => items.length > 0)
                    .map(
                      ({ items, title }) =>
                        `${items.reduce((sum, item) => sum + item.count, 0)} ${title}`,
                    )
                    .join(' · ')}
                </strong>
              </div>
              <BoardInfoContent
                sections={boardSections}
                onRolePress={openSkillPreview}
                footer={null}
              />
              <RoomGameSettings settings={settings} />
              {skillPreview}
            </PanelDialog>
          )}

          {configuration.content === null && skillPreview}

          {reviewAccess.overlay}
          {lookup.content !== null && lastNightLookup.announcements.length > 0 && (
            <PickerSheet
              title="昨夜信息"
              header={{ description: null, closeLabel: '关闭昨夜信息' }}
              open={lookup.open}
              onClose={lastNightLookup.onClose}
              onExitComplete={lookup.onExitComplete}
            >
              <div className="werewolf-night-entries">
                <Button
                  variant="outline"
                  fullWidth
                  data-testid={TESTIDS.lastNightDeathsButton}
                  onClick={lastNightLookup.showDeaths}
                >
                  <InkIcon name="moon" />
                  <span className="werewolf-night-entry">查看昨夜死讯</span>
                  <InkIcon name="next" />
                </Button>
                {lastNightLookup.announcements.map((announcement) => (
                  <Button
                    key={announcement.key}
                    variant="outline"
                    fullWidth
                    data-testid={TESTIDS.werewolfAnnouncementButton(announcement.key)}
                    onClick={() => lastNightLookup.showAnnouncement(announcement)}
                  >
                    <InkIcon name="voice" />
                    <span className="werewolf-night-entry">
                      查看{announcement.title}
                      <span className="werewolf-night-timing">{announcement.timingLabel}</span>
                    </span>
                    <InkIcon name="next" />
                  </Button>
                ))}
              </div>
            </PickerSheet>
          )}

          {reviewGrant.content !== null && (
            <ShareReviewModal
              source={shellModel.seats.source}
              open={reviewGrant.open}
              onExitComplete={reviewGrant.onExitComplete}
              seats={reviewAccess.grantSeats}
              currentAllowedSeats={state.nightReviewAllowedSeats ?? []}
              confirmKey={reviewAccess.grantKey}
              onClose={reviewAccess.closeGrant}
            />
          )}

          {nominationEditor.content !== null && (
            <ConfigScreen
              session={props.session}
              params={{ nominateMode: { roomCode } }}
              exitPath={`/room/${roomCode}`}
              onPickBoard={() => {}}
              onContinue={() => {}}
              onReturnToRoom={() => setNominationEditorTitle(null)}
              nominationDialog={{
                open: nominationEditor.open,
                title: nominationEditor.content,
                onClose: () => setNominationEditorTitle(null),
                onExitComplete: nominationEditor.onExitComplete,
              }}
            />
          )}
          {nominationList.content !== null && (
            <BoardNominationModal
              open={nominationList.open}
              onExitComplete={nominationList.onExitComplete}
              nominations={nominations}
              myUserId={userId}
              isHost={isHost}
              isReadOnly={!isSetup}
              upvoteKey={boardNominations.upvoteKey}
              withdrawKey={boardNominations.withdrawKey}
              adoptKey={boardNominations.adoptKey}
              onClose={() => setIsNominationListOpen(false)}
            />
          )}

          <StepCardPicker model={night.cardPicker} />

          <PanelDialog
            open={isGuideOpen}
            title="狼人杀玩法"
            pageTitle
            onClose={() => setIsGuideOpen(false)}
            height="expandable"
            unsavedChanges={null}
            footer={null}
          >
            <WerewolfEncyclopedia gameState={state} isHost={isHost} hasRoomContext />
          </PanelDialog>
          {notepad.content !== null && (
            <NotepadDialog
              isSeated={shellModel.viewer.seat !== null}
              activeNotepadRoom={{ roomId, userId, gameState: state }}
              open={notepad.open}
              onClose={() => setIsNotepadOpen(false)}
              onExitComplete={notepad.onExitComplete}
            />
          )}
          <BoardStrategyModal
            boardName={strategyBoardName}
            onClose={() => setStrategyBoardName(null)}
          />
          <SheriffElectionResultDialog
            model={state.sheriffElection?.phase === 'result' ? sheriffElectionPanel : null}
            remainingSeconds={remainingSeconds}
          />
        </>
      }
    />
  );
}
