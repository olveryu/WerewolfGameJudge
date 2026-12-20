/** DrawGuess room hosted by the shared entry boundary and room shell. */

import './components/DrawGuessStage.css';

import {
  type DrawGuessState,
  type DrawGuessViewModel,
  getDrawGuessOccupiedSeatCount,
} from '@game-judge/game-engine/games/drawguess/public';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';

import { GameRules } from '@/components/GameRules';
import { NestedHeadings, PlacedHeading } from '@/components/SectionHeading';
import { DrawingAnswerBanner } from '@/features/drawing/components/DrawingAnswerBanner';
import { DrawingCanvas } from '@/features/drawing/components/DrawingCanvas';
import { DRAWING_FIT_BOX_CLASS, DRAWING_FIT_CLASS } from '@/features/drawing/components/drawingFit';
import { DrawingReactionEffects } from '@/features/drawing/components/DrawingReactionEffects';
import { DrawingToolbar } from '@/features/drawing/components/DrawingToolbar';
import { DrawingWordChoiceButtons } from '@/features/drawing/components/DrawingWordChoiceButtons';
import {
  DRAWING_PALETTE,
  DRAWING_WIDTHS,
  type DrawingColor,
  type DrawingTool,
  type DrawingWidth,
  isDrawingColor,
} from '@/features/drawing/model/drawing';
import { RoomEntryBoundary } from '@/features/room/components/RoomEntryBoundary';
import { RoomGameSettings, RoomGameSummary } from '@/features/room/components/RoomGameSummary';
import {
  type RoomInformation,
  RoomInformationDialog,
} from '@/features/room/components/RoomInformationDialog';
import { RoomRanking } from '@/features/room/components/RoomRanking';
import { RoomShell } from '@/features/room/components/RoomShell';
import { RoomTaskFrame, useRoomTaskSplit } from '@/features/room/components/RoomTaskFrame';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { StageSettleRescue } from '@/features/room/components/StageSettleRescue';
import { confirmAction } from '@/features/room/confirm';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import { presentRoomCommandFailure } from '@/features/room/link/presentRoomCommandFailure';
import { isSuccessfulRoomCommand } from '@/features/room/link/roomCommandResult';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { toRankingAvatar } from '@/features/room/model/rankingAvatar';
import {
  buildGuideAction,
  ROOM_ROUND_DEALT,
  roomLobby,
} from '@/features/room/model/roomDirectoryActions';
import { buildEndedWaitingMessage } from '@/features/room/model/RoomPlayerActions';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import { exitRoomFlow } from '@/features/room/navigation/roomFlowNavigation';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { DrawGuessStatsPanel } from '@/games/drawguess/components/DrawGuessStatsPanel';
import type { DrawGuessRoomSession } from '@/games/drawguess/model/DrawGuessRoomSession';
import { drawGuessMediaTransport } from '@/games/drawguess/services/drawGuessMediaTransport';
import {
  drawGuessDrawingPainter,
  renderDrawGuessDrawing,
} from '@/games/drawguess/services/renderDrawGuessDrawing';
import { TESTIDS } from '@/testids';
import { useViewportWidth } from '@/theme/windowClass';
import { showNoticeToast } from '@/utils/alertPresets';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';
import IconTrophy from '~icons/ion/trophy';

import {
  buildDrawGuessFinalRanking,
  buildDrawGuessRoundRanking,
  rankDrawGuessRunningTotals,
  toDrawGuessStandingsRows,
} from '../model/drawGuessRanking';
import { DRAWGUESS_RULES } from '../rules';
import { DrawGuessCorrectToast } from './components/DrawGuessCorrectToast';
import { DrawGuessDrawerZeroedNote } from './components/DrawGuessDrawerZeroedNote';
import { DrawGuessGuessComposer } from './components/DrawGuessGuessComposer';
import { DrawGuessGuessLog, type DrawGuessGuessMessage } from './components/DrawGuessGuessLog';
import { DrawGuessGuessPeek } from './components/DrawGuessGuessPeek';
import { DrawGuessRankingSheet } from './components/DrawGuessRanking';
import { DrawGuessReactionPicker } from './components/DrawGuessReactionPicker';
import { createDrawGuessRoomSummarySettings } from './drawGuessRoomAdapter';
import { getDrawGuessRoomCommandFailureMessage } from './drawGuessRoomCommandFailureMessage';
import {
  type DrawGuessRoomScreenState,
  useDrawGuessRoomState,
} from './hooks/useDrawGuessRoomState';
import { drawGuessStrokeToElement, useDrawGuessStrokeSync } from './hooks/useDrawGuessStrokeSync';

type DrawGuessPhase = DrawGuessState['phase'];
type DrawGuessWordSelectPhase = Extract<DrawGuessPhase, { readonly kind: 'wordSelect' }>;
type DrawGuessDrawingPhase = Extract<DrawGuessPhase, { readonly kind: 'drawing' }>;
type DrawGuessRoundEndPhase = Extract<DrawGuessPhase, { readonly kind: 'roundEnd' }>;

/** Phone-sized column for the scrolling stages and the narrow drawing layout. */
const DRAWGUESS_STAGE_MAX_WIDTH = 430;
/**
 * Canvas with the guess log aside from this viewport width up; below it a peek strip. A content
 * threshold (docs/room-stage-layout-design.md), not a window class.
 */
const DRAWGUESS_WIDE_LAYOUT_BREAKPOINT = 768;
const DRAWGUESS_WIDE_STAGE_MAX_WIDTH = 960;
const PNG_UPLOAD_MAX_ATTEMPTS = 3;
const PNG_UPLOAD_RETRY_MS = 5000;

interface DrawGuessRoomScreenProps extends GameRoomScreenProps<'drawguess'> {
  readonly session: DrawGuessRoomSession;
  readonly review: RoomReviewContribution<DrawGuessState>;
}

/** Uses the platform entry lifecycle for direct links, joins and reconnects. */
export function DrawGuessRoomScreen(props: DrawGuessRoomScreenProps) {
  const navigate = useNavigate();
  return (
    <RoomEntryBoundary
      room={props.room}
      session={props.session}
      onExit={() => exitRoomFlow(navigate)}
    >
      {(entryController) => <DrawGuessRoomContent {...props} entryController={entryController} />}
    </RoomEntryBoundary>
  );
}

interface DrawGuessRoomContentProps extends DrawGuessRoomScreenProps {
  readonly entryController: RoomEntryController;
}

function DrawGuessRoomContent({ entryController, ...props }: DrawGuessRoomContentProps) {
  const screen = useDrawGuessRoomState({ ...props, entryController });
  const config = screen.state.config;
  const isLobby = screen.state.phase.kind === 'lobby';
  const [information, setInformation] = useState<RoomInformation>(null);
  const [isRankingOpen, setIsRankingOpen] = useState(false);
  // The ranking belongs to the in-play stage; leaving it closes the sheet (state adjusted in render).
  if (isRankingOpen && screen.stageHud === null) setIsRankingOpen(false);
  const openGuide = () => setInformation('guide');
  const openConfiguration = () => setInformation('configuration');
  const settings = createDrawGuessRoomSummarySettings(config);
  const stage = (
    <DrawGuessStage key={`${screen.state.turnIndex}:${screen.state.phase.kind}`} screen={screen} />
  );
  return (
    <RoomShell
      model={screen.shellModel}
      // No shared night steps in this game.
      stepHeading={null}
      phaseLabel={isLobby ? '待开局' : null}
      round={
        isLobby
          ? roomLobby({
              label: '开始游戏',
              occupiedSeats: getDrawGuessOccupiedSeatCount(screen.state),
            })
          : ROOM_ROUND_DEALT
      }
      directory={{
        main: [],
        guide: buildGuideAction({
          testID: TESTIDS.roomGuideButton('drawguess'),
          onPress: openGuide,
        }),
        strategy: null,
        manual: [],
        openConfiguration: isLobby ? null : openConfiguration,
      }}
      content={
        isLobby
          ? {
              kind: 'seats',
              contextHeader: null,
              beforeSeatBoard: (
                <RoomGameSummary
                  title="你画我猜"
                  playerCount={config.numberOfPlayers}
                  settings={settings}
                />
              ),
            }
          : screen.stageHud !== null
            ? {
                kind: 'stage',
                hud: screen.stageHud,
                // Round end has no details row: the standings entry leads the one row there.
                hudAction: {
                  label: '总排名',
                  ...(screen.state.phase.kind === 'roundEnd'
                    ? { placement: 'primary', icon: 'trophy' }
                    : { placement: 'details', icon: 'trophy-outline' }),
                  isOpen: isRankingOpen,
                  onOpen: () => setIsRankingOpen(true),
                },
                element: stage,
              }
            : { kind: 'workspace', element: stage }
      }
      leadingExtraActions={null}
      profileDetailsRenderer={(userId, onGamesPlayedChange) => (
        <DrawGuessStatsPanel userId={userId} onGamesPlayedChange={onGamesPlayedChange} />
      )}
      gameOverlays={
        <>
          <RoomInformationDialog
            information={information}
            guideTitle="你画我猜玩法"
            guide={<GameRules doc={DRAWGUESS_RULES} placement="room" room={null} />}
            configuration={
              <>
                <p>{`你画我猜（${config.numberOfPlayers}人）`}</p>
                <RoomGameSettings settings={settings} />
              </>
            }
            onClose={() => setInformation(null)}
          />
          {screen.reviewOverlay}
          <DrawGuessRankingSheet
            open={isRankingOpen}
            rows={toDrawGuessStandingsRows({
              ranked: rankDrawGuessRunningTotals(screen.viewModel),
              viewModel: screen.viewModel,
              effectiveSeat: screen.effectiveSeat,
              seats: screen.shellModel.seats.source,
            })}
            onClose={() => setIsRankingOpen(false)}
          />
        </>
      }
    />
  );
}

/** Picks the view for the authoritative phase; the hook already assembled the view model. */
function DrawGuessStage({ screen }: { readonly screen: DrawGuessRoomScreenState }) {
  const phase = screen.state.phase;
  let view: ReactNode;
  switch (phase.kind) {
    case 'wordSelect':
      view = <DrawGuessWordSelectView screen={screen} phase={phase} />;
      break;
    case 'drawing':
      view = <DrawGuessDrawingView screen={screen} phase={phase} />;
      break;
    case 'roundEnd':
      view = <DrawGuessRoundEndView screen={screen} phase={phase} />;
      break;
    case 'ended':
      view = <DrawGuessEndedView screen={screen} />;
      break;
    case 'lobby':
      throw new Error('[FAIL-FAST] DrawGuess stage received the lobby phase');
  }
  return <div className="drawguess-stage">{view}</div>;
}

const DRAWGUESS_RETRY_SETTLE_ACTION_KEY = 'drawguess-retry-settle';

/** One action key per offered word, so the chosen word is busy and the others are held. */
function drawGuessWordChoiceActionKey(index: number): string {
  return `drawguess-word-choice-${index}`;
}

/** Overdue notice and host retry; turn and countdown live in the room information bar. */
function DrawGuessSettleRescue({ screen }: { readonly screen: DrawGuessRoomScreenState }) {
  return (
    <StageSettleRescue
      remainingSeconds={screen.remainingSeconds}
      isOverdue={screen.isOverdue}
      isHost={screen.isHost}
      // Host rescue: re-run this phase's settle; overdue detection lives in the shared hook.
      retryKey={commandSubmitKey(DRAWGUESS_RETRY_SETTLE_ACTION_KEY, '重新推进', (actionKey) =>
        screen.submit('重新推进', { type: 'drawguess.phase.retrySettle' }, { actionKey }),
      )}
      waitingLabel="等待推进…"
    />
  );
}

/** Scrolling phone-width column used by word select, round end and the final ranking. */
/**
 * `stage`: a playing screen at the screen's side inset; `result`: the ended screen, laid out as the
 * other ranking games' results (the task frame's inset and spacing).
 */
type DrawGuessStageColumnLook = 'stage' | 'result';

function DrawGuessStageColumn({
  look,
  header,
  children,
}: {
  readonly look: DrawGuessStageColumnLook;
  readonly header: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className="drawguess-stage-scroll">
      <div className="drawguess-stage-column" data-look={look}>
        {header}
        {children}
      </div>
    </div>
  );
}

function findDisplayName(viewModel: DrawGuessViewModel, seat: number | null): string | null {
  return viewModel.seats.find((view) => view.seat === seat)?.displayName ?? null;
}

// ─── Word select ────────────────────────────────────────────────────────────

function DrawGuessWordSelectView({
  screen,
  phase,
}: {
  readonly screen: DrawGuessRoomScreenState;
  readonly phase: DrawGuessWordSelectPhase;
}) {
  const { state, viewModel, effectiveSeat, controlledSeat, submit } = screen;
  const isDrawer = viewModel.drawerSeat !== null && effectiveSeat === viewModel.drawerSeat;
  const drawerName = findDisplayName(viewModel, viewModel.drawerSeat) ?? '画手';
  // Choosing is the drawer's seat action: a host driving a bot drawer sends it with that seat.
  const chooseKey = (word: string, index: number) =>
    commandSubmitKey(drawGuessWordChoiceActionKey(index), '选择题目', (actionKey) =>
      submit(
        '选择题目',
        {
          type: 'drawguess.word.choose',
          word,
          phaseRevision: state.phaseRevision,
          turnIndex: state.turnIndex,
        },
        { controlledSeat, actionKey },
      ),
    );
  return (
    <DrawGuessStageColumn look="stage" header={<DrawGuessSettleRescue screen={screen} />}>
      {isDrawer ? (
        <section className="drawguess-section">
          <PlacedHeading
            className="drawguess-section-title"
            data-testid={TESTIDS.drawGuessWordSelectTitle}
          >
            请选择本轮题目（{phase.choices.length} 选 1）
          </PlacedHeading>
          {viewModel.choices.length === 0 ? (
            <p className="drawguess-hint">题目准备中，请稍候…</p>
          ) : (
            <DrawingWordChoiceButtons
              choices={viewModel.choices}
              chooseKey={chooseKey}
              testId={TESTIDS.drawGuessWordChoice}
            />
          )}
          <p className="drawguess-hint">作画不许写字、写数字。</p>
        </section>
      ) : (
        <section className="drawguess-section">
          <PlacedHeading
            className="drawguess-section-title"
            data-testid={TESTIDS.drawGuessWordSelectTitle}
          >
            {drawerName} 正在选词…
          </PlacedHeading>
          <p className="drawguess-hint">选词结束后开始作画，请准备猜词。</p>
        </section>
      )}
    </DrawGuessStageColumn>
  );
}

// ─── Drawing ────────────────────────────────────────────────────────────────

/** The titled guess log beside the canvas: in the body of a wide window, or the split side column. */
function DrawGuessGuessAside({
  placement,
  titleId,
  messages,
  viewerSeat,
}: {
  /** `body`: beside the canvas in the frame's body; `frame`: the split frame's side column. */
  readonly placement: 'body' | 'frame';
  readonly titleId: string;
  readonly messages: readonly DrawGuessGuessMessage[];
  readonly viewerSeat: number | null;
}) {
  return (
    <aside className="drawguess-guess-aside" data-placement={placement} aria-labelledby={titleId}>
      <PlacedHeading id={titleId} className="drawguess-guess-aside-title">
        猜词记录
      </PlacedHeading>
      <DrawGuessGuessLog messages={messages} viewerSeat={viewerSeat} />
    </aside>
  );
}

function DrawGuessDrawingView({
  screen,
  phase,
}: {
  readonly screen: DrawGuessRoomScreenState;
  readonly phase: DrawGuessDrawingPhase;
}) {
  const { state, viewModel, session, effectiveSeat, controlledSeat, remainingSeconds } = screen;
  const isWideLayout = useViewportWidth() >= DRAWGUESS_WIDE_LAYOUT_BREAKPOINT;
  // Split (a landscape window), the guess log stands in the frame's side column beside the
  // canvas; otherwise a wide window sets it beside the canvas in the body and a narrow one peeks.
  const isSplit = useRoomTaskSplit('canvas');
  const guessLog: 'side' | 'body' | 'peek' = isSplit ? 'side' : isWideLayout ? 'body' : 'peek';
  const asideTitleId = useId();
  const isDrawer = effectiveSeat === phase.drawerSeat;
  const [tool, setTool] = useState<DrawingTool>('brush');
  const [color, setColor] = useState<DrawingColor>(DRAWING_PALETTE[0].value);
  const [strokeWidth, setStrokeWidth] = useState<DrawingWidth>(DRAWING_WIDTHS[1]);
  // The draft survives a failed submit; it clears only once the server accepts the guess.
  const [draft, setDraft] = useState('');
  const hasTimeLeft = remainingSeconds !== null && remainingSeconds > 0;
  const canDraw = isDrawer && hasTimeLeft;
  const canGuess = !isDrawer && effectiveSeat !== null && hasTimeLeft;
  const isLocked = viewModel.seats.find((seat) => seat.seat === effectiveSeat)?.isLocked ?? false;
  const sync = useDrawGuessStrokeSync({
    session,
    authoritativeStrokes: phase.strokes,
    phaseRevision: state.phaseRevision,
    turnIndex: state.turnIndex,
    effectiveSeat,
    controlledSeat,
    canDraw,
  });

  const submitGuess = async (text: string): Promise<boolean> => {
    try {
      const result = await session.dispatch(
        {
          type: 'drawguess.guess.submit',
          text,
          phaseRevision: state.phaseRevision,
          turnIndex: state.turnIndex,
        },
        { controlledSeat, label: '提交猜词', durable: false },
      );
      if (isSuccessfulRoomCommand(result)) return true;
      if (result.kind === 'undelivered' && result.cause === 'throttled') {
        showNoticeToast('猜得太快了', '猜得太快了，稍后再试');
      } else {
        presentRoomCommandFailure(
          '提交猜词失败',
          result,
          getDrawGuessRoomCommandFailureMessage(result),
        );
      }
      return false;
    } catch (error: unknown) {
      handleError(error, {
        label: '提交猜词',
        logger: roomScreenLog,
        alertMessage: '提交猜词失败，请重试',
      });
      return false;
    }
  };

  return (
    <RoomTaskFrame
      gameType="drawguess"
      maxWidth={isWideLayout ? DRAWGUESS_WIDE_STAGE_MAX_WIDTH : DRAWGUESS_STAGE_MAX_WIDTH}
      body="canvas"
      testId={TESTIDS.drawGuessTaskFrame}
      header={<DrawGuessSettleRescue screen={screen} />}
      aside={
        guessLog === 'side' ? (
          <DrawGuessGuessAside
            placement="frame"
            titleId={asideTitleId}
            messages={viewModel.messages}
            viewerSeat={effectiveSeat}
          />
        ) : null
      }
      footer={
        <div className="drawguess-task-footer">
          <DrawGuessReactionPicker
            drawerSeat={phase.drawerSeat}
            reactionsBySeat={viewModel.reactionsBySeat}
            effectiveSeat={effectiveSeat}
            controlledSeat={controlledSeat}
            phaseRevision={state.phaseRevision}
            turnIndex={state.turnIndex}
            submit={screen.submit}
            entry={
              guessLog === 'peek' ? (
                <DrawGuessGuessPeek messages={viewModel.messages} viewerSeat={effectiveSeat} />
              ) : null
            }
          />
          {isDrawer ? (
            <DrawingToolbar
              tool={tool}
              color={color}
              strokeWidth={strokeWidth}
              canUndo={sync.elements.length > 0}
              canRedo={sync.canRedo}
              disabled={!canDraw}
              palette={DRAWING_PALETTE}
              widths={DRAWING_WIDTHS}
              onToolChange={setTool}
              onColorChange={(nextColor) => {
                if (isDrawingColor(nextColor)) setColor(nextColor);
              }}
              onWidthChange={(nextWidth) => {
                const width = DRAWING_WIDTHS.find((candidate) => candidate === nextWidth);
                if (width !== undefined) setStrokeWidth(width);
              }}
              onUndo={sync.undo}
              onRedo={sync.redo}
              onClear={() =>
                confirmAction({
                  label: '清空画布？',
                  body: '所有绘画内容都会被删除。',
                  tone: 'danger',
                  confirmText: '清空',
                  onConfirm: sync.clear,
                })
              }
            />
          ) : (
            <DrawGuessGuessComposer
              draft={draft}
              onDraftChange={setDraft}
              isLocked={isLocked}
              canGuess={canGuess}
              onSubmitGuess={submitGuess}
            />
          )}
        </div>
      }
    >
      <div className="drawguess-drawing-body" data-layout={guessLog === 'body' ? 'wide' : 'narrow'}>
        <div className={`drawguess-canvas-media ${DRAWING_FIT_BOX_CLASS}`}>
          <div className={`drawguess-canvas-fit ${DRAWING_FIT_CLASS}`}>
            <DrawingCanvas
              elements={sync.elements}
              tool={tool}
              color={color}
              strokeWidth={strokeWidth}
              isEnabled={canDraw}
              // The canvas draws the in-progress element on its own overlay layer.
              onElementChange={() => undefined}
              onElementComplete={sync.onElementComplete}
              onFill={(point) => sync.onFill(point, color)}
              painter={drawGuessDrawingPainter}
              testId={TESTIDS.drawGuessDrawingCanvas}
              ariaLabel="绘画画布"
            />
            <DrawingReactionEffects
              reactionsBySeat={viewModel.reactionsBySeat}
              seats={viewModel.seats}
            />
            <DrawGuessCorrectToast messages={viewModel.messages} viewerSeat={effectiveSeat} />
          </div>
        </div>
        {guessLog === 'body' && (
          <DrawGuessGuessAside
            placement="body"
            titleId={asideTitleId}
            messages={viewModel.messages}
            viewerSeat={effectiveSeat}
          />
        )}
      </div>
    </RoomTaskFrame>
  );
}

// ─── Round end ──────────────────────────────────────────────────────────────

/** Drawer side: reserve a one-time upload slot, then upload the final strokes as a PNG. */
function useDrawGuessFinalDrawingUpload(
  screen: DrawGuessRoomScreenState,
  phase: DrawGuessRoundEndPhase,
): void {
  const { session, effectiveSeat, controlledSeat, roomCode } = screen;
  const isDrawer = effectiveSeat === phase.drawerSeat;
  const hasReservation = phase.reservation !== null;
  const reserveInFlight = useRef(false);
  const uploadController = useRef<AbortController | null>(null);
  const uploadSucceeded = useRef(false);
  const uploadAttempts = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [uploadRetryTick, setUploadRetryTick] = useState(0);

  useEffect(
    () => () => {
      uploadController.current?.abort();
      if (retryTimer.current !== null) clearTimeout(retryTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!isDrawer || hasReservation || reserveInFlight.current) return;
    reserveInFlight.current = true;
    void (async () => {
      try {
        const result = await session.dispatch(
          { type: 'drawguess.drawing.reserve' },
          { controlledSeat, label: '预留画作上传', durable: false },
        );
        if (isSuccessfulRoomCommand(result)) return;
        reserveInFlight.current = false;
        presentRoomCommandFailure(
          '画作上传预留失败',
          result,
          getDrawGuessRoomCommandFailureMessage(result),
        );
      } catch (error: unknown) {
        reserveInFlight.current = false;
        handleError(error, {
          label: '预留画作上传',
          logger: roomScreenLog,
          alertMessage: '画作上传预留失败，请重试',
        });
      }
    })();
  }, [isDrawer, hasReservation, session, controlledSeat]);

  useEffect(() => {
    const reservation = phase.reservation;
    if (
      !isDrawer ||
      reservation === null ||
      phase.pngEntry !== null ||
      phase.strokes.length === 0 ||
      uploadSucceeded.current ||
      uploadController.current !== null ||
      uploadAttempts.current >= PNG_UPLOAD_MAX_ATTEMPTS
    )
      return;
    const controller = new AbortController();
    uploadController.current = controller;
    uploadAttempts.current += 1;
    const strokes = phase.strokes;
    void (async () => {
      try {
        const png = await renderDrawGuessDrawing(strokes.map(drawGuessStrokeToElement));
        const result = await drawGuessMediaTransport.uploadDrawing(
          roomCode,
          reservation.submissionId,
          png,
          controlledSeat,
          controller.signal,
        );
        if (result.kind !== 'committed' || result.outcome.kind !== 'success') {
          throw new Error('Server rejected the final DrawGuess drawing');
        }
        uploadSucceeded.current = true;
      } catch (error: unknown) {
        if (controller.signal.aborted) return;
        roomScreenLog.warn('round-end PNG upload failed', { attempt: uploadAttempts.current });
        handleError(error, {
          label: '上传终稿画作',
          logger: roomScreenLog,
          alertMessage: '画作上传失败，稍后自动重试',
        });
        retryTimer.current = setTimeout(() => {
          retryTimer.current = null;
          setUploadRetryTick((tick) => tick + 1);
        }, PNG_UPLOAD_RETRY_MS);
      } finally {
        if (uploadController.current === controller) uploadController.current = null;
      }
    })();
  }, [
    isDrawer,
    phase.reservation,
    phase.pngEntry,
    phase.strokes,
    controlledSeat,
    roomCode,
    uploadRetryTick,
  ]);
}

/** Final artwork: the stored PNG when available, else a local render of the authoritative strokes. */
function useDrawGuessFinalDrawingUri(
  screen: DrawGuessRoomScreenState,
  phase: DrawGuessRoundEndPhase,
): string | null {
  const { roomCode, controlledSeat } = screen;
  const entryId = phase.pngEntry !== null ? (phase.reservation?.entryId ?? null) : null;
  const [loaded, setLoaded] = useState<{ readonly entryId: string; readonly uri: string } | null>(
    null,
  );

  useEffect(() => {
    if (entryId === null) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const uri = await drawGuessMediaTransport.readDrawingDataUri(
          roomCode,
          entryId,
          controlledSeat,
          controller.signal,
        );
        if (!controller.signal.aborted) setLoaded({ entryId, uri });
      } catch (error: unknown) {
        if (controller.signal.aborted) return;
        // The round-end view redraws the drawing from its strokes, so the failure is only reported.
        handleError(error, { label: '读取终稿画作', logger: roomScreenLog, feedback: false });
      }
    })();
    return () => controller.abort();
  }, [entryId, roomCode, controlledSeat]);

  return loaded !== null && loaded.entryId === entryId ? loaded.uri : null;
}

/**
 * The round's end: the answer banner (who drew it, how many guessers got it, the final drawing
 * as its thumbnail), the zeroed note, this round's board, then the reaction keys. The guessers
 * are every seat but the drawer's, the same count the engine settles 全员猜中 on: a game starts
 * only with the room full and seats cannot change once it runs. The drawing opens fullscreen
 * once its image is uploaded; until then the thumbnail is the read-only canvas.
 */
function DrawGuessRoundEndView({
  screen,
  phase,
}: {
  readonly screen: DrawGuessRoomScreenState;
  readonly phase: DrawGuessRoundEndPhase;
}) {
  const { state, viewModel, effectiveSeat, controlledSeat } = screen;
  useDrawGuessFinalDrawingUpload(screen, phase);
  const pngUri = useDrawGuessFinalDrawingUri(screen, phase);
  const drawerName = findDisplayName(viewModel, phase.drawerSeat);
  if (drawerName === null) {
    throw new Error(`[FAIL-FAST] DrawGuess round end: drawer seat ${phase.drawerSeat} has no view`);
  }
  return (
    <DrawGuessStageColumn look="result" header={<DrawGuessSettleRescue screen={screen} />}>
      <DrawingAnswerBanner
        label="本轮答案"
        answer={phase.word}
        artist={{
          seat: phase.drawerSeat,
          displayName: drawerName,
          avatar: toRankingAvatar(screen.shellModel.seats.source, phase.drawerSeat, 'drawguess'),
        }}
        guessed={{
          kind: 'tally',
          guessed: phase.guessedSeats.length,
          guessers: state.config.numberOfPlayers - 1,
        }}
        thumbnail={
          pngUri !== null ? (
            <img
              crossOrigin="anonymous"
              className="drawguess-round-picture"
              src={pngUri}
              alt="本轮画作终稿"
              data-testid={TESTIDS.drawGuessRoundPicture}
            />
          ) : (
            <DrawingCanvas
              elements={phase.strokes.map(drawGuessStrokeToElement)}
              tool="brush"
              color={DRAWING_PALETTE[0].value}
              strokeWidth={DRAWING_WIDTHS[1]}
              isEnabled={false}
              onElementChange={() => undefined}
              onElementComplete={() => undefined}
              onFill={() => undefined}
              painter={drawGuessDrawingPainter}
              testId={TESTIDS.drawGuessDrawingCanvas}
              ariaLabel="本轮画作终稿"
            />
          )
        }
        fullscreen={pngUri === null ? null : { src: pngUri, alt: '本轮画作终稿' }}
        reactions={{
          sceneKey: state.turnIndex,
          reactionsBySeat: viewModel.reactionsBySeat,
          seats: viewModel.seats,
        }}
      />
      <DrawGuessDrawerZeroedNote visible={viewModel.drawerZeroed} />
      <RoomRanking
        kind="round"
        title="本轮得分"
        columns={['本轮', '总分']}
        rows={buildDrawGuessRoundRanking({
          viewModel,
          phase,
          effectiveSeat,
          seats: screen.shellModel.seats.source,
        })}
      />
      <DrawGuessReactionPicker
        drawerSeat={phase.drawerSeat}
        reactionsBySeat={viewModel.reactionsBySeat}
        effectiveSeat={effectiveSeat}
        controlledSeat={controlledSeat}
        phaseRevision={state.phaseRevision}
        turnIndex={state.turnIndex}
        submit={screen.submit}
        entry={null}
      />
    </DrawGuessStageColumn>
  );
}

// ─── Ended ──────────────────────────────────────────────────────────────────

function DrawGuessEndedView({ screen }: { readonly screen: DrawGuessRoomScreenState }) {
  const { viewModel, userId, isHost, mySeat } = screen;
  const waitingMessage = buildEndedWaitingMessage({
    isEnded: true,
    viewer: { userId, isHost, seat: mySeat },
  });
  return (
    <DrawGuessStageColumn
      look="result"
      header={<RoomTaskHeading icon={<IconTrophy />} title="本局结束" />}
    >
      <NestedHeadings>
        <RoomRanking
          kind="final"
          title="最终排名"
          rows={buildDrawGuessFinalRanking({
            viewModel,
            effectiveSeat: screen.effectiveSeat,
            seats: screen.shellModel.seats.source,
          })}
        />
        {waitingMessage !== null && <p className="drawguess-hint">{waitingMessage}</p>}
      </NestedHeadings>
    </DrawGuessStageColumn>
  );
}
