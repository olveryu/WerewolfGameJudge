/** Shared visual frame for every game room. Game adapters provide models and explicit slots. */
import './RoomShell.css';
import '@/components/HeaderSurface.css';

import { type ReactElement, type ReactNode, useRef, useState } from 'react';

import pines from '@/assets/journal/pines.svg';
import { AccountEntryButton, PackCountBadge } from '@/components/avatar/AccountAvatar';
import { IconButton } from '@/components/IconButton';
import type { IoniconName } from '@/components/icons/IonIcon';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { type KeyGroup, KeyGroupProvider } from '@/components/keyGroup';
import { Pressable } from '@/components/Pressable';
import { SHADOW_SCROLLER_CLASS } from '@/components/scrollEdge';
import { Spinner } from '@/components/Spinner';
import { useOverlayContent } from '@/components/useOverlayContent';
import { useRoomActionZone } from '@/features/room/hooks/useRoomActionZone';
import { useRoomArrangement } from '@/features/room/hooks/useRoomLayout';
import { useMountedTasks } from '@/features/room/hooks/useRoomTasks';
import { useRoomWholeUnitFit } from '@/features/room/hooks/useRoomWholeUnitFit';
import { isAudioPlaybackLocked } from '@/features/room/model/audioPlaybackLock';
import { resolveHostTaskView } from '@/features/room/model/resolveHostTaskView';
import type { RoomBoardStatusInput } from '@/features/room/model/resolveRoomBoardStatus';
import {
  buildRoomActionZone,
  listRoomZoneKeyIds,
  type RoomActionZoneInput,
  type RoomStepHeading,
  type RoomZoneInteraction,
} from '@/features/room/model/RoomActionZone';
import type { RoomBoardStatusModel, RoomStatusNotice } from '@/features/room/model/RoomBoardStatus';
import {
  listRoomDirectoryEntries,
  type RoomEntryMoment,
  type RoomRound,
  selectRoomEntryLookups,
} from '@/features/room/model/roomDirectoryActions';
import { resolveRoomKeyState } from '@/features/room/model/roomKeyState';
import {
  buildRoomMenu,
  isRoomMenuEmpty,
  type RoomMenuDirectory,
  type RoomMenuModel,
} from '@/features/room/model/RoomMenu';
import type { RoomHeaderUserAction, RoomShellModel } from '@/features/room/model/RoomShellModel';
import { assertRoomStageShellModel, type RoomStageHudModel } from '@/features/room/model/RoomStage';
import { openAssistant, useAssistantAvailable } from '@/services/assistant/assistantBridge';
import { TESTIDS } from '@/testids';

import { PlayerProfileCard } from './PlayerProfileCard';
import { RoomActionStatus } from './RoomActionStatus';
import { RoomActionZone, type RoomWaitingMessage } from './RoomActionZone';
import { RoomMenuSheet } from './RoomMenuSheet';
import { RoomSeatBoard } from './RoomSeatBoard';
import { RoomShareDialog } from './RoomShareDialog';
import { RoomStageHud, type RoomStageHudEntry, type RoomStageHudRenderer } from './RoomStageHud';
import { ConnectionStatusBar, ControlledSeatBanner, RoomSeatConfirmModal } from './RoomStatusBars';

type RoomShellContent =
  | {
      readonly kind: 'seats';
      readonly lobbyMasthead?: { readonly title: string; readonly illustration: string } | null;
      readonly contextHeader: ReactElement | null;
      /**
       * The game's status for the one bar above the seats, replacing the shell's phase status.
       * Data only: the shell renders the bar, so a game cannot add another.
       */
      readonly boardStatus?: RoomBoardStatusModel | null;
      readonly statusScene?: RoomBoardStatusInput['scene'];
      /** The current actor's step countdown, shown in the prompt instead of a tally. */
      readonly stepDeadlineAt?: number | null;
      /** The shell's status icon, used when the game's status sets none. */
      readonly statusIcon?: IoniconName;
      /** Public text lines kept inside the one bar in every phase, rendered by the shell. */
      readonly statusNotices?: readonly RoomStatusNotice[];
      readonly beforeSeatBoard: ReactElement;
    }
  | { readonly kind: 'workspace'; readonly element: ReactElement }
  /**
   * An in-play stage (docs/room-stage-layout-design.md): the information bar over the game's
   * element and no action zone; the game's own dock holds its controls.
   */
  | {
      readonly kind: 'stage';
      readonly hud: RoomStageHudModel;
      /** A render slot may embed the shared HUD in the game's own stage panel. */
      readonly element: ReactElement | ((renderHud: RoomStageHudRenderer) => ReactElement);
      /** Optional game-owned entry beside secondary HUD information, drawn by the HUD. */
      readonly hudAction?: RoomStageHudEntry;
      /** The game opens player profiles from the roster sheet; omitted, the rows stay plain. */
      readonly onOpenRosterProfile?: (seat: number) => void;
    };

function RoomStageContent({
  content,
  model,
}: {
  readonly content: Extract<RoomShellContent, { readonly kind: 'stage' }>;
  readonly model: RoomShellModel;
}) {
  const embedded = typeof content.element === 'function';
  const renderHud: RoomStageHudRenderer = (context = null, tone = 'neutral') => (
    <RoomStageHud
      gameType={model.gameType}
      hud={content.hud}
      seats={model.seats.source}
      canTakeOverBots={model.capabilities.canTakeOverBots}
      controlledSeat={model.controlledSeat}
      action={content.hudAction}
      onOpenProfile={content.onOpenRosterProfile}
      embedded={embedded}
      context={context}
      tone={tone}
    />
  );
  return (
    <div className="room-stage-column">
      {typeof content.element === 'function' ? (
        <div className="room-stage-body">{content.element(renderHud)}</div>
      ) : (
        <>
          {renderHud(null)}
          <div className="room-stage-body">{content.element}</div>
        </>
      )}
    </div>
  );
}

/** The signed-in user's avatar (or a person glyph) with the unopened-pack badge; opens settings. */
function RoomUserButton({ action }: { readonly action: RoomHeaderUserAction }) {
  const { user, packCount } = action;
  return (
    <AccountEntryButton
      user={user}
      onPress={action.onPress}
      testId={TESTIDS.roomUserSettingsButton}
    >
      {packCount !== null && <PackCountBadge count={packCount} />}
    </AccountEntryButton>
  );
}

function RoomTitle({ model }: { readonly model: RoomShellModel }) {
  return (
    <div className="room-header-center">
      <h1 className="room-header-title">
        <Pressable
          data-testid={TESTIDS.roomHeaderTitle}
          aria-describedby="room-title-hint"
          onClick={model.header.onTitlePress}
        >
          <span className="room-header-title-text">房间 {model.roomCode}</span>
        </Pressable>
      </h1>
      <span id="room-title-hint" className="visually-hidden">
        连续点击四次进入管理后台
      </span>
    </div>
  );
}

/** True while a row of the menu owns the room's in-flight submission. */
function isMenuSubmitting(menu: RoomMenuModel, commands: KeyGroup): boolean {
  return menu.sections.some((section) =>
    section.groups.some((group) =>
      group.rows.some((row) => resolveRoomKeyState(commands, row.press).kind === 'busy'),
    ),
  );
}

export function RoomShell({
  model,
  content,
  leadingExtraActions,
  directory,
  zoneInteraction = null,
  seatHint = null,
  waitingMessage,
  stepHeading,
  phaseLabel = null,
  round,
  gameOverlays,
  profileDetailsRenderer,
}: {
  readonly model: RoomShellModel;
  readonly content: RoomShellContent;
  readonly leadingExtraActions: ReactNode;
  readonly directory: RoomMenuDirectory;
  /** A confirmation, selection or private notice the game has in progress. */
  readonly zoneInteraction?: RoomZoneInteraction | null;
  /** What the seats do while they take the tap directly. */
  readonly seatHint?: string | null;
  readonly waitingMessage?: RoomWaitingMessage | null;
  /**
   * The viewer's current step: it titles their ungrouped actions and carries the role it is
   * shown as. Null in a game without shared steps, or between steps.
   */
  readonly stepHeading: RoomStepHeading | null;
  readonly phaseLabel?: string | null;
  /** Whether the round has dealt (`RoomRound`): the lobby, with its seat call, or the dealt round. */
  readonly round: RoomRound;
  readonly gameOverlays: ReactNode;
  /** Renders the profile card's game-specific stats section when the model carries gameDetails. */
  readonly profileDetailsRenderer?: (
    statsUserId: string,
    onGamesPlayedChange: (gamesPlayed: number | null) => void,
  ) => ReactNode;
}) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const assistantAvailable = useAssistantAvailable(model.gameType);
  // Only a seats room splits: a stage's game and a workspace lay out their own content.
  const contentRef = useRef<HTMLDivElement>(null);
  const arrangement = useRoomArrangement(contentRef, content.kind === 'seats');
  useRoomWholeUnitFit(contentRef, arrangement);
  const hostManagement = model.hostManagement;
  const isStage = content.kind === 'stage';
  useMountedTasks(
    model.interactionTasks?.filter((task) =>
      task.entry === 'stage'
        ? isStage
        : task.entry === 'seat' && !isStage && content.kind !== 'workspace',
    ),
  );
  const seatCall = round.seatCall;
  const masthead = content.kind === 'seats' ? content.lobbyMasthead : null;
  const seatsMissing = seatCall === null ? 0 : model.seats.source.count - seatCall.occupiedSeats;
  const fullPrefix = masthead ? '' : '座位已满，';
  const lobbyTask =
    seatCall === null || hostManagement === null
      ? null
      : resolveHostTaskView(hostManagement, {
          gameType: model.gameType,
          phase: model.phase,
          step: model.step,
        });
  const lobbyTitle =
    seatCall === null
      ? null
      : seatsMissing > 0
        ? '等待玩家入座'
        : model.viewer.isHost &&
            lobbyTask?.body.kind === 'moves' &&
            lobbyTask.body.moves.some(
              (move) =>
                move.standing === 'awaited' &&
                resolveRoomKeyState(model.commands, move.action.press).kind === 'ready',
            )
          ? `${fullPrefix}可以${seatCall.label}`
          : `${fullPrefix}等待房主${seatCall.label}`;
  const share = model.capabilities.canShareRoom;
  const profile = useOverlayContent(model.profile);
  if (isStage) {
    assertRoomStageShellModel(model);
    if (round.moment === 'lobby') {
      throw new Error(
        `${model.gameType} room phase "${model.phase}" declares the lobby on a stage`,
      );
    }
    const invalidAction = hostManagement?.actions.find(
      (action) => action.stageMenuRole === undefined,
    );
    if (invalidAction !== undefined) {
      throw new Error(
        `${model.gameType} room phase "${model.phase}" has host action "${invalidAction.key}" outside the stage menu`,
      );
    }
  }
  // The lobby and the dealt round (as the game declares) each give the lookup bar their own room
  // entries; a stage has no action zone, so its entries all stay in the menu.
  const entryMoment: RoomEntryMoment = isStage ? 'stage' : round.moment;
  const zoneInput: RoomActionZoneInput = {
    gameType: model.gameType,
    phase: model.phase,
    stepId: model.step,
    // Narration plays: the whole action zone, lookup bar included, folds away; the menu stays.
    isHidden: isAudioPlaybackLocked(model.isAudioPlaying) || isStage,
    playerActions: model.playerActions,
    hostManagement,
    interaction: zoneInteraction,
    step: stepHeading,
    seatHint,
    roomLookups: selectRoomEntryLookups(listRoomDirectoryEntries(directory), entryMoment),
  };
  const { zone, pressKey } = useRoomActionZone(
    buildRoomActionZone(zoneInput),
    model.commands,
    model.interactionTasks,
    JSON.stringify([
      model.gameType,
      model.roomCode,
      model.viewer.userId,
      model.viewer.isHost,
      model.viewer.seat,
      model.controlledSeat?.seat,
      model.phase,
      model.step,
    ]),
  );
  const menu = buildRoomMenu({
    playerActions: model.playerActions,
    hostManagement,
    directory: assistantAvailable
      ? {
          ...directory,
          manual: [
            ...directory.manual,
            {
              key: 'assistant',
              label: '小助手',
              category: 'resource',
              icon: 'chatbubble-ellipses-outline',
              opensDialog: true,
              press: { kind: 'open', onPress: () => openAssistant(model.gameType) },
            },
          ],
        }
      : directory,
    share: share.isAllowed ? share : { isAllowed: false, reason: share.reason },
    zoneKeyIds: listRoomZoneKeyIds(zoneInput),
  });
  const isMenuBusy = isMenuSubmitting(menu, model.commands);
  const menuProps = {
    'aria-haspopup': 'dialog' as const,
    'aria-expanded': isMenuOpen,
    'aria-busy': isMenuBusy,
    onClick: () => setIsMenuOpen(true),
    'data-testid': TESTIDS.roomMenuButton,
  };
  const menuIcon = isMenuBusy ? <Spinner size="sm" inKey /> : <InkIcon name="menu" />;

  // Every submit key under the shell (zone, menu, dialogs, the game's own stage and overlays)
  // reads the room's group from here.
  return (
    <KeyGroupProvider group={model.commands}>
      <div
        className="room-shell"
        data-game={model.gameType}
        data-assistant={assistantAvailable || undefined}
        data-testid={TESTIDS.roomScreenRoot}
      >
        <header
          className="room-header page-header-band page-header-surface"
          data-testid={TESTIDS.roomHeader}
          data-phase={model.phase}
          {...(model.step === null ? {} : { 'data-step': model.step })}
          data-narration={model.isAudioPlaying ? 'playing' : 'idle'}
        >
          <div className="room-header-side" data-side="leading">
            <IconButton
              label="离开房间"
              variant="plain"
              icon={<InkIcon name="back" />}
              {...model.header.back}
              data-testid={TESTIDS.roomBackButton}
            />
            {leadingExtraActions}
          </div>
          <RoomTitle model={model} />
          <div className="room-header-side" data-side="trailing">
            {!masthead && !isRoomMenuEmpty(menu) && (
              <IconButton label="菜单" variant="plain" icon={menuIcon} {...menuProps} />
            )}
            {model.header.userAction !== null && (
              <RoomUserButton action={model.header.userAction} />
            )}
          </div>
        </header>
        {/* Banner slot: the connection bar first (nothing while live), then a bot-seat takeover. */}
        <ConnectionStatusBar
          status={model.connection.status}
          pendingDurableCount={model.connection.pendingDurableCount}
          onRetryNow={model.connection.onRetryNow}
        />
        {/* Stage content reports the takeover as a chip in its information bar instead. */}
        {model.controlledSeat !== null && !isStage && (
          <ControlledSeatBanner model={model.controlledSeat} />
        )}
        {/*
         * One tree for both arrangements, so turning the window never
         * remounts a seat board, a configuration card or a key in flight: in the column the board
         * column scrolls above the action zone; split, the board column is a subgrid whose seats
         * take the window's height on the inline-start side and whose context header and
         * information stand above the action zone on the inline-end side.
         */}
        <div
          ref={contentRef}
          className="room-content"
          data-arrangement={arrangement}
          data-testid={TESTIDS.roomContent}
        >
          {content.kind === 'seats' ? (
            <div
              className="room-board-column"
              data-fit-seats={
                (arrangement === 'column' &&
                  (content.statusScene !== undefined ||
                    content.boardStatus?.paper?.kind === 'brief')) ||
                undefined
              }
            >
              {(masthead || content.contextHeader !== null) && (
                <div className="room-context-header">
                  {masthead && (
                    <div className="room-lobby-masthead">
                      <span>{masthead.title}</span>
                      {!isRoomMenuEmpty(menu) && (
                        <Pressable {...menuProps}>
                          <span className="room-lobby-menu">房间菜单 {menuIcon}</span>
                        </Pressable>
                      )}
                    </div>
                  )}
                  {content.contextHeader}
                </div>
              )}
              {/* Split, the information takes its content's height or ends under the last whole
                  unit the column holds, scrolling past it under its shadows (scrollEdge.css); in
                  the column it never scrolls on its own. */}
              <div
                className={
                  arrangement === 'split'
                    ? `room-board-information ${SHADOW_SCROLLER_CLASS}`
                    : 'room-board-information'
                }
                data-testid={TESTIDS.roomBoardInformation}
              >
                <div
                  className={masthead ? 'room-board-status ink-scene' : 'room-board-status'}
                  data-testid={TESTIDS.roomBoardStatus}
                >
                  {masthead && (
                    <>
                      <InkWash src={pines} className="ink-landscape" />
                      <InkWash src={masthead.illustration} className="room-lobby-art" />
                    </>
                  )}
                  <RoomActionStatus
                    model={model.playerActions}
                    isAudioPlaying={model.isAudioPlaying}
                    stepDeadlineAt={content.stepDeadlineAt ?? null}
                    board={{
                      phaseLabel: masthead
                        ? [
                            phaseLabel,
                            `${model.seats.source.count} 人`,
                            seatCall !== null && seatsMissing === 0 ? '座位已满' : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')
                        : phaseLabel,
                      lobbyTitle,
                      lobbyDetail:
                        seatCall !== null && seatsMissing > 0 ? `还差 ${seatsMissing} 人` : null,
                      icon: masthead ? null : (content.statusIcon ?? null),
                      gameStatus: content.boardStatus ?? null,
                      scene: content.statusScene,
                      notices: content.statusNotices ?? [],
                    }}
                  />
                </div>
                {content.beforeSeatBoard}
              </div>
              <div className="room-board-seats">
                <RoomSeatBoard model={model.seats} arrangement={arrangement} />
              </div>
            </div>
          ) : content.kind === 'stage' ? (
            <RoomStageContent content={content} model={model} />
          ) : (
            <div className="room-workspace">{content.element}</div>
          )}
          {content.kind === 'workspace' && (
            <div className="room-bottom-status">
              <RoomActionStatus model={model.playerActions} isAudioPlaying={model.isAudioPlaying} />
            </div>
          )}
          <RoomActionZone
            waitingMessage={waitingMessage}
            scene={content.kind === 'seats' && content.statusScene !== undefined}
            tasks={model.interactionTasks}
            seats={model.seats.source}
            zone={zone}
            onKeyPress={pressKey}
            placement={arrangement === 'split' ? 'side' : 'dock'}
          />
        </div>
        <RoomMenuSheet menu={menu} open={isMenuOpen} onClose={() => setIsMenuOpen(false)} />
        <RoomSeatConfirmModal model={model.seatConfirmation} />
        {profile.content !== null && (
          <PlayerProfileCard
            gameType={model.gameType}
            open={profile.open}
            onExitComplete={profile.onExitComplete}
            model={profile.content}
            roomCode={model.roomCode}
            {...(profileDetailsRenderer === undefined ? {} : { profileDetailsRenderer })}
          />
        )}
        <RoomShareDialog model={model.share} />
        {gameOverlays}
      </div>
    </KeyGroupProvider>
  );
}
