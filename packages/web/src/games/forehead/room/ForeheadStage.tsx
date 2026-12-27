/**
 * The running game for one viewer: a fixed task heading, the candidates in one scrolling panel and
 * a fixed footer. A turn is two answers, each with its own pair of keys: first whether the player
 * asked a question (asking costs, not asking is free), then whether they guess. Everyone's
 * identity opens in a sheet from the heading. Only the room's answer changes the table.
 */
import './ForeheadStage.css';

import {
  type ForeheadCommand,
  type ForeheadTurnStep,
  getForeheadCard,
} from '@game-judge/game-engine/games/forehead/public';
import { type ReactNode, type Ref, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { ActionArt } from '@/components/ActionArt';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { modalPresenceStore } from '@/components/modalPresence';
import { PlacedHeading } from '@/components/SectionHeading';
import { ZONE_CONFIRM_ARM_DELAY_MS } from '@/features/room/components/RoomActionZone';
import { RoomStagePanel } from '@/features/room/components/RoomStagePanel';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { taskSubmit, useMountedTasks, useStageTask } from '@/features/room/hooks/useRoomTasks';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { ForeheadCardArt, ForeheadPenalty } from '@/games/forehead/components/ForeheadCardArt';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import { ForeheadCandidates } from './ForeheadCandidates';
import { ForeheadIdentitiesKey, ForeheadPublicTable } from './ForeheadPlayers';
import {
  type ForeheadActivePanel,
  type ForeheadSolvedPanel,
  type ForeheadStageModel,
  getForeheadBoardSeat,
  toForeheadStageModel,
} from './foreheadStageModel';
import type { ForeheadMarks } from './hooks/useForeheadMarks';
import type { ForeheadRoomScreenState } from './hooks/useForeheadRoomState';
import { useSettledKey } from './hooks/useSettledKey';

/** The widest the table grows, so a card stays a card on a foldable or a tablet. */
const FOREHEAD_STAGE_MAX_WIDTH = 520;

const ACTION_KEYS = {
  asked: 'forehead-asked',
  notAsked: 'forehead-not-asked',
  guess: 'forehead-guess',
  pass: 'forehead-pass',
} as const;

/** The commands that answer each step of a turn. */
const STEP_COMMANDS = {
  ask: ['forehead.turn.ask'],
  guess: ['forehead.turn.guess', 'forehead.turn.pass'],
} satisfies Readonly<Record<ForeheadTurnStep, readonly ForeheadCommand['type'][]>>;

interface ForeheadStageProps {
  readonly screen: ForeheadRoomScreenState;
  readonly stage: ForeheadStageModel;
}

/** The stage of whichever seat the viewer acts for; a new game or seat starts from a clean one. */
export function ForeheadStage({ screen, stage }: ForeheadStageProps) {
  const { panel, gameSequence } = stage;
  switch (panel.kind) {
    case 'active':
      return (
        <ForeheadGuessing
          key={`${gameSequence}:${panel.seat}`}
          screen={screen}
          stage={stage}
          panel={panel}
          marks={requireMarks(screen)}
        />
      );
    case 'solved':
      return (
        <ForeheadSolved
          key={`${gameSequence}:${panel.seat}`}
          stage={stage}
          panel={panel}
          marks={requireMarks(screen)}
        />
      );
    case 'spectator':
      return (
        <ForeheadHelping stage={stage} title="正在旁观，下一局可以入座">
          <ForeheadPublicTable board={stage.board} />
        </ForeheadHelping>
      );
    case 'removed':
      return (
        <ForeheadHelping stage={stage} title="房主已将你移出座位" note="正在旁观，下一局可以入座">
          <ForeheadPublicTable board={stage.board} />
        </ForeheadHelping>
      );
  }
}

function requireMarks({ marks }: ForeheadRoomScreenState): ForeheadMarks {
  if (marks === null) throw new Error('[FAIL-FAST] A Forehead seat with cards has no marks');
  return marks;
}

function TaskHead({
  stage,
  title,
  note = null,
  children = null,
}: {
  readonly stage: ForeheadStageModel;
  readonly title: string;
  readonly note?: string | null;
  /** Keys beside the title. */
  readonly children?: ReactNode;
}) {
  return (
    <div className="forehead-head">
      <ActionArt
        name={
          stage.isMyTurn
            ? 'mask'
            : stage.panel.kind === 'solved'
              ? 'seal'
              : stage.panel.kind === 'active'
                ? 'speech'
                : 'eye'
        }
        className="forehead-head-art"
      />
      <div className="forehead-head-copy">
        <PlacedHeading className="forehead-head-title">{title}</PlacedHeading>
        {(stage.isControlled || note !== null) && (
          <p className="forehead-head-note">
            {stage.isControlled && (
              <Badge tone="muted" size="xs">
                测试代控
              </Badge>
            )}
            {note}
          </p>
        )}
      </div>
      {children !== null && <div className="forehead-head-keys">{children}</div>}
    </div>
  );
}

/** A viewer without cards: what they may still see. */
function ForeheadHelping({
  stage,
  title,
  note = null,
  children,
}: {
  readonly stage: ForeheadStageModel;
  readonly title: string;
  readonly note?: string | null;
  readonly children: ReactNode;
}) {
  return (
    <RoomTaskFrame
      gameType="forehead"
      header={<TaskHead stage={stage} title={title} note={note} />}
      maxWidth={FOREHEAD_STAGE_MAX_WIDTH}
      footer={null}
      testId={TESTIDS.foreheadStage}
    >
      <div className="forehead-scroll" data-last data-testid={TESTIDS.foreheadScroll}>
        {children}
      </div>
    </RoomTaskFrame>
  );
}

/** The one scrolling panel of a seat with cards. */
function CandidatePanel({
  ref,
  isLast,
  children,
}: {
  readonly ref?: Ref<HTMLDivElement>;
  /** No footer stands below, so the panel itself ends above the home indicator. */
  readonly isLast: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div
      ref={ref}
      className="forehead-scroll"
      data-last={isLast || undefined}
      tabIndex={-1}
      role="group"
      aria-label="候选牌"
      data-testid={TESTIDS.foreheadScroll}
    >
      {children}
    </div>
  );
}

/** Solved: the seat's own card stays on top while the cards it guessed from stay to read below. */
function ForeheadSolved({
  stage,
  panel,
  marks,
}: {
  readonly stage: ForeheadStageModel;
  readonly panel: ForeheadSolvedPanel;
  readonly marks: ForeheadMarks;
}) {
  return (
    <RoomTaskFrame
      gameType="forehead"
      header={
        <>
          <TaskHead
            stage={stage}
            title={stage.isControlled ? `${panel.seat + 1} 号已猜中` : '你猜中了，继续帮大家回答'}
          >
            <ForeheadIdentitiesKey stage={stage} panel={panel} />
          </TaskHead>
          <OwnCard stage={stage} seat={panel.seat} cardId={panel.cardId} />
        </>
      }
      maxWidth={FOREHEAD_STAGE_MAX_WIDTH}
      footer={null}
      testId={TESTIDS.foreheadStage}
    >
      <CandidatePanel isLast>
        <ForeheadCandidates
          panel={panel}
          marks={marks}
          mode={{ kind: 'solved', ownId: panel.cardId }}
        />
      </CandidatePanel>
    </RoomTaskFrame>
  );
}

function OwnCard({
  stage,
  seat,
  cardId,
}: {
  readonly stage: ForeheadStageModel;
  readonly seat: number;
  readonly cardId: string;
}) {
  const card = useRef<HTMLDivElement>(null);
  // The guess key that had the focus is gone: the focus moves to the answer, which reads it once.
  useEffect(() => {
    if (document.activeElement === document.body) card.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      ref={card}
      tabIndex={-1}
      className="forehead-own-target"
      data-testid={TESTIDS.foreheadOwnCard}
    >
      <RoomStagePanel tone="success" density="compact">
        <div className="forehead-own">
          <span className="forehead-own-picture">
            <ForeheadCardArt cardId={cardId} />
          </span>
          <strong className="forehead-own-word">{getForeheadCard(cardId).name}</strong>
          <ForeheadPenalty count={getForeheadBoardSeat(stage.board, seat).penalty} />
        </div>
      </RoomStagePanel>
    </div>
  );
}

/** A guess being chosen; it belongs to one turn and never outlives it. */
interface Pick {
  readonly turnSequence: number;
  readonly cardId: string | null;
  /** The player left the app while this guess was on its way: it ends with that attempt. */
  readonly isAbandoned: boolean;
}

/** What the heading says: the question of the step the seat is in. */
function describeTask(
  stage: ForeheadStageModel,
  panel: ForeheadActivePanel,
  isPicking: boolean,
): { readonly title: string; readonly note: string | null } {
  if (isPicking) return { title: '选一张你认为是自己的牌', note: '选好后按下方确认才算数' };
  if (!stage.isMyTurn) return { title: '点牌排除不可能的选项', note: null };
  const seat = `${panel.seat + 1} 号`;
  if (stage.board.step === 'ask') {
    return {
      title: stage.isControlled ? `轮到 ${seat}了，问个是非问题` : '轮到你了，问个是非问题',
      note: '问了 +1 罚签，不问不加',
    };
  }
  return {
    title: stage.isControlled ? `${seat}要猜自己是谁吗？` : '要猜自己是谁吗？',
    note: '猜错 +1 罚签，不猜不加',
  };
}

function ForeheadGuessing({
  screen,
  stage,
  panel,
  marks,
}: ForeheadStageProps & {
  readonly panel: ForeheadActivePanel;
  readonly marks: ForeheadMarks;
}) {
  const { board, isMyTurn, gameSequence } = stage;
  const { controlledSeat, commands } = screen;
  const [pick, setPick] = useState<Pick | null>(null);
  const candidates = useRef<HTMLDivElement>(null);

  // Leaving the app drops an unsent choice, so nobody comes back to a half-made guess. One that
  // is on its way stays on screen until the room answers it, and goes if it never arrived.
  const isSubmitting = commands.holds([ACTION_KEYS.guess]);
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'hidden') return;
      setPick((current) =>
        current === null || !isSubmitting ? null : { ...current, isAbandoned: true },
      );
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [isSubmitting]);

  // The next step's keys stand where this one's did, and the last player still guessing gets the
  // next turn at once: a double press must not answer a question the player has not read. A turn
  // can also open under a dialog (the news of the guess that began it, 看身份), whose closing press
  // must not reach the keys either: the time counts while nothing covers them.
  const isCovered = useSyncExternalStore(
    modalPresenceStore.subscribe,
    modalPresenceStore.getSnapshot,
  ).open;
  const isStepSettled = useSettledKey(
    isMyTurn && !isCovered ? `${board.turnSequence}:${board.step}` : null,
    ZONE_CONFIRM_ARM_DELAY_MS,
  );
  // Each answer of a turn is a task of its own: the room records when it opened and what sent it.
  const tasks = useStageTask(
    screen,
    `${gameSequence}:${board.turnSequence}:${board.step}`,
    isMyTurn ? 'ready' : null,
    STEP_COMMANDS[board.step],
  );
  useMountedTasks(tasks);
  const submit = taskSubmit(screen.submit, tasks);
  const isPicking =
    isMyTurn && board.step === 'guess' && pick !== null && pick.turnSequence === board.turnSequence;
  const isGuessable = (cardId: string) =>
    !panel.wrongIds.includes(cardId) && !marks.excludedIds.has(cardId);
  const pickedId =
    isPicking && pick.cardId !== null && isGuessable(pick.cardId) ? pick.cardId : null;
  const isLive = screen.shellModel.connection.status.kind === 'live';
  const turn = { gameSequence, turnSequence: board.turnSequence, seat: panel.seat };

  // The keys under the cards have just changed: back to the first row, with the focus on the
  // cards, so neither the page nor the shell moves.
  const showCandidates = () => {
    const scroller = candidates.current;
    if (scroller === null) throw new Error('[FAIL-FAST] Forehead candidates are not mounted');
    scroller.scrollTop = 0;
    scroller.focus({ preventScroll: true });
  };
  const startPicking = () => {
    setPick({ turnSequence: board.turnSequence, cardId: null, isAbandoned: false });
    showCandidates();
  };
  const cancelPicking = () => {
    setPick(null);
    showCandidates();
  };

  /** One answer of the turn; a press that came before the keys settled answers nothing. */
  const answerKey = (key: string, label: string, command: Parameters<typeof submit>[1]) =>
    commandSubmitKey(key, label, async (actionKey) => {
      if (!isStepSettled) return;
      await submit(label, command, { controlledSeat, actionKey });
    });

  const guess = async (cardId: string, actionKey: string) => {
    const isAccepted = await submit(
      '猜牌',
      { type: 'forehead.turn.guess', ...turn, cardId },
      { controlledSeat, actionKey },
    );
    if (!isAccepted) {
      setPick((current) => (current?.isAbandoned === true ? null : current));
      return;
    }
    setPick(null);
    // Only the guesser's own device names the card; everyone else sees the count move.
    const snapshot = screen.session.getSnapshot();
    if (snapshot.phase !== 'ready') return;
    const after = toForeheadStageModel(snapshot.room.state, controlledSeat);
    if (
      after !== null &&
      after.gameSequence === gameSequence &&
      after.panel.kind === 'active' &&
      after.panel.seat === panel.seat &&
      after.panel.wrongIds.includes(cardId)
    ) {
      showNoticeToast(
        `${getForeheadCard(cardId).name}猜错了，+1 罚签`,
        '这张牌已锁定，本局不能再选',
      );
    }
  };

  const head = describeTask(stage, panel, isPicking);
  return (
    <RoomTaskFrame
      gameType="forehead"
      header={
        <TaskHead stage={stage} title={head.title} note={head.note}>
          <ForeheadIdentitiesKey stage={stage} panel={panel} />
        </TaskHead>
      }
      maxWidth={FOREHEAD_STAGE_MAX_WIDTH}
      testId={TESTIDS.foreheadStage}
      footer={
        !isMyTurn ? null : isPicking ? (
          <div className="forehead-keys" data-picking>
            <DraftFieldset legend="猜测" submittedBy={[ACTION_KEYS.guess]}>
              <Button
                variant="ghost"
                fullWidth
                onClick={cancelPicking}
                data-testid={TESTIDS.foreheadCancelPick}
              >
                取消
              </Button>
            </DraftFieldset>
            {marks.selectableCount === 0 && marks.excludedIds.size > 0 ? (
              <Button fullWidth onClick={marks.restoreAll} data-testid={TESTIDS.foreheadRestoreAll}>
                恢复手动排除
              </Button>
            ) : (
              <Button
                fullWidth
                disabled={pickedId === null || !isLive}
                submit={commandSubmitKey(ACTION_KEYS.guess, '猜牌', async (actionKey) => {
                  if (!isStepSettled) return;
                  if (pickedId === null)
                    throw new Error('[FAIL-FAST] Forehead guess without a card');
                  await guess(pickedId, actionKey);
                })}
                data-testid={TESTIDS.foreheadGuess}
                data-armed={isStepSettled}
              >
                {pickedId === null ? '确认猜测' : `确认猜${getForeheadCard(pickedId).name}`}
              </Button>
            )}
          </div>
        ) : board.step === 'ask' ? (
          // Both steps put the key that goes on at the left and the free way out at the right.
          <div className="forehead-keys">
            <Button
              fullWidth
              disabled={!isLive}
              submit={answerKey(ACTION_KEYS.asked, '我问完了', {
                type: 'forehead.turn.ask',
                ...turn,
                asked: true,
              })}
              data-testid={TESTIDS.foreheadAsked}
              data-armed={isStepSettled}
            >
              我问完了
            </Button>
            <Button
              variant="secondary"
              fullWidth
              disabled={!isLive}
              submit={answerKey(ACTION_KEYS.notAsked, '不问', {
                type: 'forehead.turn.ask',
                ...turn,
                asked: false,
              })}
              data-testid={TESTIDS.foreheadNotAsked}
              data-armed={isStepSettled}
            >
              不问
            </Button>
          </div>
        ) : (
          // The guess key stands where the pick's 取消 does, so a double press on 取消 reopens the
          // pick instead of ending the turn.
          <div className="forehead-keys">
            <Button
              fullWidth
              onClick={() => {
                if (isStepSettled) startPicking();
              }}
              data-testid={TESTIDS.foreheadPick}
              data-armed={isStepSettled}
            >
              我要猜
            </Button>
            <Button
              variant="secondary"
              fullWidth
              disabled={!isLive}
              submit={answerKey(ACTION_KEYS.pass, '不猜', { type: 'forehead.turn.pass', ...turn })}
              data-testid={TESTIDS.foreheadPass}
              data-armed={isStepSettled}
            >
              不猜
            </Button>
          </div>
        )
      }
    >
      <CandidatePanel ref={candidates} isLast={!isMyTurn}>
        <ForeheadCandidates
          panel={panel}
          marks={marks}
          mode={
            isPicking
              ? {
                  kind: 'pick',
                  pickedId,
                  onPick: (cardId) =>
                    setPick({ turnSequence: board.turnSequence, cardId, isAbandoned: false }),
                  isSubmitting,
                }
              : { kind: 'sort' }
          }
        />
      </CandidatePanel>
    </RoomTaskFrame>
  );
}
