/**
 * The running game for one viewer: a fixed task heading, one scrolling panel (the candidates, then
 * the other players' identities) and a fixed footer. A turn starts with its question already
 * recorded by the room, so its player asks aloud at once and then passes or guesses. Marking cards
 * is local; guessing, passing and surrendering go to the room and only its answer changes the table.
 */
import './ForeheadStage.css';

import { getForeheadCard } from '@game-judge/game-engine/games/forehead/public';
import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react';

import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { InkIcon } from '@/components/InkIcon';
import { PlacedHeading } from '@/components/SectionHeading';
import { ZONE_CONFIRM_ARM_DELAY_MS } from '@/features/room/components/RoomActionZone';
import { RoomStagePanel } from '@/features/room/components/RoomStagePanel';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { ForeheadCardArt, ForeheadPenalty } from '@/games/forehead/components/ForeheadCardArt';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import { ForeheadCandidates } from './ForeheadCandidates';
import { ForeheadIdentities, ForeheadPublicTable } from './ForeheadPlayers';
import {
  type ForeheadActivePanel,
  type ForeheadCardPanel,
  type ForeheadSolvedPanel,
  type ForeheadStageModel,
  getForeheadBoardSeat,
  toForeheadStageModel,
} from './foreheadStageModel';
import { ForeheadTools } from './ForeheadTools';
import type { ForeheadMarks } from './hooks/useForeheadMarks';
import type { ForeheadRoomScreenState } from './hooks/useForeheadRoomState';

/** The widest the table grows, so a card stays a card on a foldable or a tablet. */
const FOREHEAD_STAGE_MAX_WIDTH = 520;

import { taskSubmit, useMountedTasks, useStageTask } from '@/features/room/hooks/useRoomTasks';

const ACTION_KEYS = {
  guess: 'forehead-guess',
  pass: 'forehead-pass',
} as const;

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
    case 'surrendered':
      return (
        <ForeheadHelping
          stage={stage}
          title={
            stage.isControlled ? `${panel.seat + 1} 号已认输，本局不排名` : '已认输，本局不排名'
          }
          note="自己的身份等本局结束再揭晓"
        >
          <IdentitySection stage={stage} others={panel.others} />
        </ForeheadHelping>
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
  if (marks === null) throw new Error('[FAIL-FAST] A Forehead seat with cards has no local marks');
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

/** Solved: the seat's own card stays on top while its cards and the identities scroll below. */
function ForeheadSolved({
  stage,
  panel,
  marks,
}: {
  readonly stage: ForeheadStageModel;
  readonly panel: ForeheadSolvedPanel;
  readonly marks: ForeheadMarks;
}) {
  const sections = useTableSections();
  return (
    <RoomTaskFrame
      gameType="forehead"
      header={
        <>
          <TaskHead
            stage={stage}
            title={stage.isControlled ? `${panel.seat + 1} 号已猜中` : '你猜中了，继续帮大家回答'}
          >
            <ShowIdentitiesKey sections={sections} />
          </TaskHead>
          <OwnCard stage={stage} seat={panel.seat} cardId={panel.cardId} />
        </>
      }
      maxWidth={FOREHEAD_STAGE_MAX_WIDTH}
      footer={null}
      testId={TESTIDS.foreheadStage}
    >
      <TableSections
        sections={sections}
        stage={stage}
        others={panel.others}
        isLast
        onShowCandidates={() => showSection(sections.scroller, sections.candidates)}
      >
        <ForeheadCandidates
          panel={panel}
          marks={marks}
          mode={{ kind: 'solved', ownId: panel.cardId }}
        />
      </TableSections>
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
    <div ref={card} tabIndex={-1} data-testid={TESTIDS.foreheadOwnCard}>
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

function IdentitySection({
  stage,
  others,
}: {
  readonly stage: ForeheadStageModel;
  readonly others: ForeheadActivePanel['others'];
}) {
  return (
    <section className="forehead-section">
      <PlacedHeading className="forehead-section-title">
        <ActionArt name="eye" />
        其他人的身份
      </PlacedHeading>
      <ForeheadIdentities board={stage.board} others={others} />
    </section>
  );
}

/** Moves only the panel's own scroll, then focus, so neither the page nor the shell moves. */
function showSection(
  { current: scroller }: RefObject<HTMLElement | null>,
  { current: section }: RefObject<HTMLElement | null>,
): void {
  if (scroller === null || section === null) {
    throw new Error('[FAIL-FAST] Forehead panel section is not mounted');
  }
  scroller.scrollTop += section.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  section.focus({ preventScroll: true });
}

interface TableSectionRefs {
  readonly scroller: RefObject<HTMLDivElement | null>;
  readonly candidates: RefObject<HTMLDivElement | null>;
  readonly identities: RefObject<HTMLDivElement | null>;
}

function useTableSections(): TableSectionRefs {
  const scroller = useRef<HTMLDivElement>(null);
  const candidates = useRef<HTMLDivElement>(null);
  const identities = useRef<HTMLDivElement>(null);
  return { scroller, candidates, identities };
}

function ShowIdentitiesKey({ sections }: { readonly sections: TableSectionRefs }) {
  return (
    <Button
      variant="text"
      onClick={() => showSection(sections.scroller, sections.identities)}
      data-testid={TESTIDS.foreheadShowIdentities}
    >
      看身份
      <InkIcon name="down" />
    </Button>
  );
}

/** The one scrolling panel of a seat with cards: its candidates, then everyone else's identity. */
function TableSections({
  sections: { scroller, candidates, identities },
  stage,
  others,
  isLast,
  onShowCandidates,
  children,
}: {
  readonly sections: TableSectionRefs;
  readonly stage: ForeheadStageModel;
  readonly others: ForeheadCardPanel['others'];
  /** No footer stands below, so the panel itself ends above the home indicator. */
  readonly isLast: boolean;
  readonly onShowCandidates: () => void;
  /** The candidates. */
  readonly children: ReactNode;
}) {
  const identitiesTitleId = useId();
  return (
    <div
      ref={scroller}
      className="forehead-scroll"
      data-last={isLast || undefined}
      data-testid={TESTIDS.foreheadScroll}
    >
      <div
        ref={candidates}
        className="forehead-section"
        tabIndex={-1}
        role="group"
        aria-label="候选牌"
      >
        {children}
      </div>
      <div
        ref={identities}
        className="forehead-section"
        tabIndex={-1}
        role="group"
        aria-labelledby={identitiesTitleId}
      >
        <div className="forehead-section-head">
          <PlacedHeading id={identitiesTitleId} className="forehead-section-title">
            其他人的身份
          </PlacedHeading>
          <Button
            variant="text"
            onClick={onShowCandidates}
            data-testid={TESTIDS.foreheadShowCandidates}
          >
            回候选
            <InkIcon name="up" />
          </Button>
        </div>
        <ForeheadIdentities board={stage.board} others={others} />
      </div>
    </div>
  );
}

/**
 * Whether this turn has been on screen long enough to be passed on purpose. Every turn costs, and
 * the last player still guessing gets the next one at once, under the key they just pressed: a
 * double press must not give that one away too.
 */
function useSettledTurn(turnSequence: number, isMyTurn: boolean): boolean {
  const [settledTurn, setSettledTurn] = useState<number | null>(null);
  useEffect(() => {
    if (!isMyTurn) return undefined;
    const timer = setTimeout(() => setSettledTurn(turnSequence), ZONE_CONFIRM_ARM_DELAY_MS);
    return () => clearTimeout(timer);
  }, [turnSequence, isMyTurn]);
  return settledTurn === turnSequence;
}

/** A guess being chosen; it belongs to one turn and never outlives it. */
interface Pick {
  readonly turnSequence: number;
  readonly cardId: string | null;
  /** The player left the app while this guess was on its way: it ends with that attempt. */
  readonly isAbandoned: boolean;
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
  const { board, isMyTurn, gameSequence, isControlled } = stage;
  const { controlledSeat, commands } = screen;
  const [pick, setPick] = useState<Pick | null>(null);
  const sections = useTableSections();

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

  const isTurnSettled = useSettledTurn(board.turnSequence, isMyTurn);
  const tasks = useStageTask(
    screen,
    `${gameSequence}:${board.turnSequence}`,
    isMyTurn ? 'ready' : null,
    ['forehead.turn.guess', 'forehead.turn.pass'],
  );
  useMountedTasks(tasks);
  const submit = taskSubmit(screen.submit, tasks);
  const isPicking = isMyTurn && pick !== null && pick.turnSequence === board.turnSequence;
  const isGuessable = (cardId: string) =>
    !panel.wrongIds.includes(cardId) && !marks.excludedIds.has(cardId);
  const pickedId =
    isPicking && pick.cardId !== null && isGuessable(pick.cardId) ? pick.cardId : null;
  const isLive = screen.shellModel.connection.status.kind === 'live';
  const turn = { gameSequence, turnSequence: board.turnSequence, seat: panel.seat };

  const showCandidates = () => showSection(sections.scroller, sections.candidates);
  const startPicking = () => {
    setPick({ turnSequence: board.turnSequence, cardId: null, isAbandoned: false });
    showCandidates();
  };
  const cancelPicking = () => {
    setPick(null);
    showCandidates();
  };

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

  const self = isControlled ? `${panel.seat + 1} 号` : '你';
  const head = isPicking
    ? { title: '选一张你认为是自己的牌', note: '选好后按下方确认才算数' }
    : isMyTurn
      ? {
          title: `轮到${isControlled ? ` ${self}` : self}了，问个是非问题`,
          note: '已自动 +1 罚签，听完回答再选',
        }
      : { title: '点牌排除不可能的选项', note: null };

  return (
    <RoomTaskFrame
      gameType="forehead"
      header={
        <TaskHead stage={stage} title={head.title} note={head.note}>
          <ShowIdentitiesKey sections={sections} />
          <ForeheadTools screen={screen} gameSequence={gameSequence} panel={panel} marks={marks} />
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
                  if (pickedId === null)
                    throw new Error('[FAIL-FAST] Forehead guess without a card');
                  await guess(pickedId, actionKey);
                })}
                data-testid={TESTIDS.foreheadGuess}
              >
                {pickedId === null ? '确认猜测' : `确认猜${getForeheadCard(pickedId).name}`}
              </Button>
            )}
          </div>
        ) : (
          // The guess key stands where the pick's 取消 does, so a double press on 取消 reopens the
          // pick instead of passing the turn.
          <div className="forehead-keys">
            <Button fullWidth onClick={startPicking} data-testid={TESTIDS.foreheadPick}>
              猜一个
            </Button>
            <Button
              variant="secondary"
              fullWidth
              disabled={!isLive}
              submit={commandSubmitKey(ACTION_KEYS.pass, '本轮不猜', async (actionKey) => {
                if (!isTurnSettled) return;
                await submit(
                  '本轮不猜',
                  { type: 'forehead.turn.pass', ...turn },
                  { controlledSeat, actionKey },
                );
              })}
              data-testid={TESTIDS.foreheadPass}
              data-armed={isTurnSettled}
            >
              本轮不猜
            </Button>
          </div>
        )
      }
    >
      <TableSections
        sections={sections}
        stage={stage}
        others={panel.others}
        isLast={!isMyTurn}
        onShowCandidates={showCandidates}
      >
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
      </TableSections>
    </RoomTaskFrame>
  );
}
import { ActionArt } from '@/components/ActionArt';
