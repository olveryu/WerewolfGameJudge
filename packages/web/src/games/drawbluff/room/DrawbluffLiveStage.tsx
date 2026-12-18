import './stage/drawbluffStage.css';

import {
  DRAWBLUFF_REASONS,
  type DrawbluffView,
} from '@game-judge/game-engine/games/drawbluff/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';
import { useCallback, useEffect, useReducer, useState } from 'react';

import { Button } from '@/components/Button';
import { DrawingReactionChips } from '@/features/drawing/components/DrawingReactionChips';
import {
  DRAWING_PALETTE,
  DRAWING_WIDTHS,
  type DrawingColor,
  type DrawingTool,
  type DrawingWidth,
  isDrawingColor,
} from '@/features/drawing/model/drawing';
import {
  countDrawingReactions,
  DRAWING_REACTION_TYPES,
} from '@/features/drawing/model/drawingReactions';
import {
  type SeatDrawing,
  useSeatDrawingDraft,
} from '@/features/drawing/model/useSeatDrawingDraft';
import type { DrawingMediaTransport } from '@/features/drawing/services/createDrawingMediaTransport';
import { StageSettleRescue } from '@/features/room/components/StageSettleRescue';
import { useStageDeadline } from '@/features/room/hooks/useStageDeadline';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { toRankingAvatar } from '@/features/room/model/rankingAvatar';
import { ApiError } from '@/platform/http/ApiError';
import { TESTIDS } from '@/testids';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

import {
  readOwnVote,
  requireOwnAnswer,
  requireOwnPrompt,
  requireOwnWordChoices,
} from '../model/drawbluffOwnSubmissions';
import { buildDrawbluffFinalRanking, buildDrawbluffRoundRanking } from '../model/drawbluffRanking';
import { requireSeatPlayer } from '../model/drawbluffSeats';
import { drawbluffRenderer } from '../services/drawbluffMedia';
import {
  type DrawbluffDrawingCollection,
  requireDrawbluffInk,
  useDrawbluffDrawingCollection,
} from './hooks/useDrawbluffDrawingCollection';
import type { DrawbluffRoomScreenState } from './hooks/useDrawbluffRoomState';
import { DrawbluffAnswerTask, type DrawbluffArtwork } from './stage/DrawbluffAnswerTask';
import { DrawbluffDrawingTask, type DrawbluffDrawingTaskProps } from './stage/DrawbluffDrawingTask';
import { DrawbluffEnded } from './stage/DrawbluffEnded';
import type { DrawbluffPictureState } from './stage/DrawbluffPictureFrame';
import { DrawbluffReveal } from './stage/DrawbluffReveal';
import { buildDrawbluffRevealModel, type DrawbluffPerson } from './stage/drawbluffRevealModel';
import { DrawbluffVoteTask } from './stage/DrawbluffVoteTask';
import { DrawbluffWaiting } from './stage/DrawbluffWaiting';
import { DrawbluffWordSelectTask } from './stage/DrawbluffWordSelectTask';

type Picture = { readonly entryId: string; readonly uri: string };

/** Who looks at the picture on the table: a guesser (seated, not its artist), its artist, or a spectator. */
type PictureViewer =
  | { readonly kind: 'guesser'; readonly seat: number }
  | { readonly kind: 'artist'; readonly prompt: string }
  | { readonly kind: 'spectator' };

/**
 * The round's data owner: drafts, the current picture, submissions and keys, kept across the
 * drawing → collecting and the picture's writing → voting → reveal (the key below remounts per
 * picture, stage and seat, while the loaded picture, the per-seat drafts and the drawing
 * collection live here). It picks one stage component per `match.stage` and viewer and hands it
 * only what that stage reads.
 */
export function DrawbluffRoundStage({
  screen,
  media,
}: {
  readonly screen: DrawbluffRoomScreenState;
  readonly media: DrawingMediaTransport<DrawbluffView>;
}) {
  const [inputs] = useState(() => new Map<number | null, SeatDrawing>());
  const [answers] = useState(() => new Map<string, string>());
  const [picture, setPicture] = useState<Picture | null>(null);
  const collection = useDrawbluffDrawingCollection({ screen, media, inputs });
  const match = screen.state.match;
  return (
    <DrawbluffLiveStage
      key={`${match?.pictureIndex}:${match?.stage}:${screen.effectiveSeat}`}
      screen={screen}
      media={media}
      inputs={inputs}
      answers={answers}
      picture={picture}
      setPicture={setPicture}
      collection={collection}
    />
  );
}

function DrawbluffLiveStage({
  screen,
  media,
  inputs,
  answers,
  picture,
  setPicture,
  collection,
}: {
  readonly screen: DrawbluffRoomScreenState;
  readonly media: DrawingMediaTransport<DrawbluffView>;
  readonly inputs: Map<number | null, SeatDrawing>;
  readonly answers: Map<string, string>;
  readonly picture: Picture | null;
  readonly setPicture: (picture: Picture) => void;
  readonly collection: DrawbluffDrawingCollection;
}) {
  const { match } = screen.state;
  const {
    draft,
    updateDraft,
    persistElement,
    snapshot: drawingSnapshot,
  } = useSeatDrawingDraft(inputs, screen.effectiveSeat);
  const [tool, setTool] = useState<DrawingTool>('brush');
  const [color, setColor] = useState<DrawingColor>(DRAWING_PALETTE[0].value);
  const [width, setWidth] = useState<DrawingWidth>(DRAWING_WIDTHS[1]);
  const answerKey = `${match?.pictureIndex}:${screen.effectiveSeat}`;
  const [answer, setAnswer] = useState(() => answers.get(answerKey) ?? '');
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  // Set when this viewer's own answer or vote was accepted: the result line takes focus once.
  const [focusResult, setFocusResult] = useState(false);
  const clearFocusResult = useCallback(() => setFocusResult(false), []);
  const [failedPicture, setFailedPicture] = useState<{
    readonly entryId: string;
    readonly kind: 'expired' | 'failed';
  } | null>(null);
  const [pictureAttempt, retryPicture] = useReducer((attempt: number) => attempt + 1, 0);
  // One settle countdown per stage: every artist done (drawing), every answer done (writing) or
  // every vote in (voting). Only voting shows the overdue rescue; the others show the shared
  // countdown beside their ready key and close through the same scheduled settle.
  const settle = useStageDeadline({ deadlineAt: match?.deadlineAt ?? null });
  const isExpired = settle.remainingSeconds === 0;
  const entryId = match?.currentPicture?.entryId ?? null;

  useEffect(() => {
    if (entryId === null || picture?.entryId === entryId) return;
    const controller = new AbortController();
    void media
      .readDrawingDataUri(screen.roomCode, entryId, screen.controlledSeat, controller.signal)
      .then((uri) => {
        if (!controller.signal.aborted) setPicture({ entryId, uri });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          const expired = error instanceof ApiError && error.isHttp() && error.status === 410;
          setFailedPicture({ entryId, kind: expired ? 'expired' : 'failed' });
          if (!expired)
            handleError(error, {
              label: '读取画作',
              logger: roomScreenLog,
              alertMessage: '画作加载失败，请检查网络后重试',
            });
        }
      });
    return () => controller.abort();
  }, [entryId, screen.roomCode, screen.controlledSeat, pictureAttempt, media, picture, setPicture]);

  if (match === null) throw new Error('[FAIL-FAST] drawbluff(stage): requires a match');
  const seat = screen.effectiveSeat;
  const fields = {
    gameSequence: screen.state.gameSequence,
    round: match.round,
    pictureIndex: match.pictureIndex,
  };

  if (match.stage === 'waitingWords') return <DrawbluffWaiting state={{ kind: 'dealing' }} />;
  if (match.stage === 'wordError') {
    if (match.wordError === null)
      throw new Error('[FAIL-FAST] drawbluff(wordSelect): word error stage without a reason');
    return <DrawbluffWaiting state={{ kind: 'dealFailed', reason: match.wordError }} />;
  }
  if (match.stage === 'wordSelect') {
    if (seat === null) return <DrawbluffWaiting state={{ kind: 'spectatingChoice' }} />;
    const choices = requireOwnWordChoices(match, seat);
    if (choices.selected !== null)
      return <DrawbluffWaiting state={{ kind: 'chosen', word: choices.selected }} />;
    return (
      <DrawbluffWordSelectTask
        options={choices.options}
        chooseKey={(word, index) =>
          commandSubmitKey(`drawbluff-word-${index}`, '选择题目', (actionKey) =>
            screen.submit(
              '选择题目',
              {
                type: 'drawbluff.word.choose',
                gameSequence: screen.state.gameSequence,
                round: match.round,
                word,
              },
              { controlledSeat: screen.controlledSeat, actionKey, durable: true },
            ),
          )
        }
      />
    );
  }

  const drawingTask = (artist: number, ready: DrawbluffDrawingTaskProps['ready']) => {
    return (
      <DrawbluffDrawingTask
        prompt={requireOwnPrompt(match, artist)}
        elements={draft.elements}
        tool={tool}
        color={color}
        width={width}
        painter={drawbluffRenderer.painter}
        ready={ready}
        onToolChange={setTool}
        onColorChange={(value) => {
          if (!isDrawingColor(value))
            throw new Error(`[FAIL-FAST] drawbluff(drawing): invalid color ${value}`);
          setColor(value);
        }}
        onWidthChange={(value) => {
          const found = DRAWING_WIDTHS.find((item) => item === value);
          if (found === undefined)
            throw new Error(`[FAIL-FAST] drawbluff(drawing): invalid width ${value}`);
          setWidth(found);
        }}
        onElementComplete={(element) => updateDraft({ type: 'element.add', element })}
        onElementChange={persistElement}
        onFill={(point) => {
          const element = drawbluffRenderer.createFillElement(draft.elements, point, color);
          if (element !== null) updateDraft({ type: 'element.add', element });
        }}
        onUndo={() => updateDraft({ type: 'element.undo' })}
        onClear={() => updateDraft({ type: 'drawing.clear' })}
      />
    );
  };

  if (match.stage === 'collecting') {
    if (seat !== null && collection.status === 'failed')
      return (
        <DrawbluffWaiting
          state={{ kind: 'collectFailed' }}
          footer={
            <Button onClick={collection.retry} data-testid={TESTIDS.drawbluffCollectRetry}>
              重新上传
            </Button>
          }
        />
      );
    // The page reloaded after 完成编辑 and lost this seat's drawing: draw it again and hand it in.
    if (seat !== null && collection.lostSeats.includes(seat))
      return drawingTask(seat, {
        isReady: false,
        deadlineAt: null,
        isExpired: false,
        submit: commandSubmitKey('drawbluff-drawing-ready', '完成编辑', (actionKey) =>
          collection.submitDrawing(seat, drawingSnapshot().elements, actionKey),
        ),
      });
    if (collection.lostSeats.length > 0)
      return <DrawbluffWaiting state={{ kind: 'botDrawingsLost', seats: collection.lostSeats }} />;
    return <DrawbluffWaiting state={{ kind: 'collecting' }} />;
  }

  if (match.stage === 'drawing') {
    if (seat === null) return <DrawbluffWaiting state={{ kind: 'spectatingDrawing' }} />;
    const isReady = match.readyDrawingSeats.includes(seat);
    // 完成编辑 only marks the seat done: the drawing stays on this device until the settle
    // countdown ends and the collection uploads it. Neither mark is durable: a lost one is pressed
    // again, and the countdown never settles on a mark the room did not take.
    const setReady = async (actionKey: string) => {
      if (!isReady && !requireDrawbluffInk(drawingSnapshot().elements)) return false;
      return screen.submit(
        isReady ? '继续编辑' : '完成编辑',
        {
          type: 'drawbluff.drawing.ready.set',
          gameSequence: fields.gameSequence,
          round: fields.round,
          isReady: !isReady,
        },
        { controlledSeat: screen.controlledSeat, actionKey },
      );
    };
    return drawingTask(seat, {
      isReady,
      deadlineAt: match.deadlineAt,
      isExpired,
      submit: commandSubmitKey(
        'drawbluff-drawing-ready',
        isReady ? '继续编辑' : '完成编辑',
        setReady,
      ),
    });
  }

  const rankingInput = {
    match,
    viewModel: screen.viewModel,
    effectiveSeat: seat,
    seats: screen.shellModel.seats.source,
  };
  if (match.stage === 'ended') {
    return (
      <DrawbluffEnded
        ranking={buildDrawbluffFinalRanking(rankingInput)}
        reactionCounts={countDrawingReactions(
          match.history.flatMap((item) => Object.values(item.reactions)),
        )}
      />
    );
  }

  // Writing, voting and reveal: one picture is on the table.
  const currentPicture = match.currentPicture;
  if (currentPicture === null)
    throw new Error(
      `[FAIL-FAST] drawbluff(${match.stage}): picture ${match.pictureIndex} is not on the table`,
    );
  const artistSeat = currentPicture.artistSeat;
  const artistName = requireSeatPlayer(screen.viewModel, artistSeat);
  const viewer: PictureViewer =
    seat === null
      ? { kind: 'spectator' }
      : seat === artistSeat
        ? { kind: 'artist', prompt: requireOwnPrompt(match, seat) }
        : { kind: 'guesser', seat };
  const pictureState: DrawbluffPictureState =
    picture !== null && picture.entryId === entryId
      ? { kind: 'loaded', uri: picture.uri }
      : failedPicture?.entryId !== entryId
        ? { kind: 'loading' }
        : failedPicture.kind === 'expired'
          ? { kind: 'expired' }
          : {
              kind: 'failed',
              retry: () => {
                setFailedPicture(null);
                retryPicture();
              },
            };
  const reactions = {
    pictureNumber: match.pictureIndex + 1,
    reactionsBySeat: match.reactions,
    seats: screen.viewModel.seats.map((item) => ({
      seat: item.seat,
      displayName: `${formatSeat(item.seat)} ${item.displayName}`,
    })),
  };
  const artwork: DrawbluffArtwork = {
    artistSeat,
    artistName,
    alt: `${formatSeat(artistSeat)} ${artistName}的画`,
    picture: pictureState,
    reactions,
  };
  // A guesser sends one reaction per picture; afterwards all three chips are disabled. The answer
  // and vote cards share a row with the chips (compact); the reveal gives them their own row.
  const reactionChipsFor = (guesser: number, size: 'compact' | 'regular') => {
    const sent = match.reactions[guesser] ?? null;
    return (
      <DrawingReactionChips
        size={size}
        choices={DRAWING_REACTION_TYPES.map((kind) => ({
          kind,
          selected: sent === kind,
          press: {
            submit: commandSubmitKey(`drawbluff-reaction-${kind}`, '送出互动', (actionKey) =>
              screen.submit(
                '送出互动',
                { type: 'drawbluff.reaction.submit', ...fields, reaction: kind },
                { controlledSeat: screen.controlledSeat, actionKey },
              ),
            ),
            disabled: sent !== null,
          },
        }))}
      />
    );
  };

  if (match.stage === 'writing') {
    if (viewer.kind === 'artist')
      return <DrawbluffAnswerTask artwork={artwork} viewer="artist" prompt={viewer.prompt} />;
    if (viewer.kind === 'spectator')
      return <DrawbluffAnswerTask artwork={artwork} viewer="spectator" />;
    const ownAnswer = match.submittedAnswerSeats.includes(viewer.seat)
      ? requireOwnAnswer(match, viewer.seat)
      : null;
    const isReady = ownAnswer !== null;
    // 完成编辑 sends the answer and runs its checks then (a duplicate of the prompt or of an answer
    // already done is refused); 继续编辑 takes it back. Neither is durable: a lost mark is simply
    // pressed again.
    const setReady = async (actionKey: string) => {
      if (ownAnswer !== null && answer.trim().length === 0) {
        answers.set(answerKey, ownAnswer);
        setAnswer(ownAnswer);
      }
      return screen.submit(
        isReady ? '继续编辑' : '完成编辑',
        isReady
          ? { type: 'drawbluff.answer.ready.set', ...fields, isReady: false }
          : { type: 'drawbluff.answer.ready.set', ...fields, isReady: true, text: answer.trim() },
        {
          controlledSeat: screen.controlledSeat,
          actionKey,
          onRejection: (reason, message) => {
            if (
              reason !== DRAWBLUFF_REASONS.answerDuplicate &&
              reason !== DRAWBLUFF_REASONS.answerEmpty &&
              reason !== DRAWBLUFF_REASONS.answerTooLong
            )
              return false;
            setAnswerError(message);
            return true;
          },
        },
      );
    };
    return (
      <DrawbluffAnswerTask
        artwork={artwork}
        viewer="guesser"
        reactionChips={reactionChipsFor(viewer.seat, 'compact')}
        composer={{
          value: ownAnswer ?? answer,
          error: answerError,
          onChange: (value) => {
            answers.set(answerKey, value);
            setAnswer(value);
            setAnswerError(null);
          },
          isReady,
          deadlineAt: match.deadlineAt,
          isExpired,
          submit: commandSubmitKey(
            'drawbluff-answer-ready',
            isReady ? '继续编辑' : '完成编辑',
            setReady,
          ),
        }}
      />
    );
  }

  if (match.stage === 'voting') {
    const choices = match.choices.map((choice) => ({
      id: choice.id,
      label: choice.text,
      isOwn: seat !== null && choice.ownSeats.includes(seat),
    }));
    // The settle countdown every guesser's vote arms, shown by the shared countdown sentence; at
    // its end the rescue waits, and once overdue the host re-drives the reveal.
    const { remainingSeconds } = settle;
    // Nothing before the countdown is armed: an empty element would still give the frame a footer.
    const rescue =
      remainingSeconds === null ? null : (
        <StageSettleRescue
          remainingSeconds={remainingSeconds}
          isOverdue={settle.isOverdue}
          isHost={screen.isHost}
          retryKey={commandSubmitKey('drawbluff-retry-settle', '重新推进', (actionKey) =>
            screen.submit('重新推进', { type: 'drawbluff.phase.retrySettle' }, { actionKey }),
          )}
          waitingLabel="正在揭晓答案…"
        />
      );
    if (viewer.kind === 'artist')
      return (
        <DrawbluffVoteTask
          artwork={artwork}
          choices={choices}
          countdownSeconds={remainingSeconds}
          rescue={rescue}
          viewer="artist"
          prompt={viewer.prompt}
        />
      );
    if (viewer.kind === 'spectator')
      return (
        <DrawbluffVoteTask
          artwork={artwork}
          choices={choices}
          countdownSeconds={remainingSeconds}
          rescue={rescue}
          viewer="spectator"
        />
      );
    const cast = readOwnVote(match, viewer.seat);
    const pick = selected ?? cast;
    // A changeable vote is not durable (packages/web/AGENTS.md): a lost one is simply picked again.
    const submitVote = async (actionKey: string) => {
      // The key is disabled until a pick differs from the cast vote; a press without one is a bug.
      if (pick === null || pick === cast)
        throw new Error(
          `[FAIL-FAST] drawbluff(vote): seat ${viewer.seat} confirmed picture ${match.pictureIndex} without a new choice`,
        );
      const accepted = await screen.submit(
        cast === null ? '确认选择' : '修改投票',
        { type: 'drawbluff.vote.submit', ...fields, optionId: pick },
        { controlledSeat: screen.controlledSeat, actionKey },
      );
      if (accepted) setFocusResult(true);
      return accepted;
    };
    return (
      <DrawbluffVoteTask
        artwork={artwork}
        choices={choices}
        countdownSeconds={remainingSeconds}
        rescue={rescue}
        viewer="guesser"
        reactionChips={reactionChipsFor(viewer.seat, 'compact')}
        vote={{
          selected: pick,
          cast,
          onSelect: setSelected,
          submitPress: { submit: commandSubmitKey('drawbluff-submit', '提交', submitVote) },
          focusCast: focusResult,
          onCastFocused: clearFocusResult,
        }}
      />
    );
  }

  const person = (personSeat: number): DrawbluffPerson => ({
    seat: personSeat,
    displayName: requireSeatPlayer(screen.viewModel, personSeat),
    avatar: toRankingAvatar(screen.shellModel.seats.source, personSeat, 'drawbluff'),
  });
  const revealModel = buildDrawbluffRevealModel(match, person);
  return (
    <DrawbluffReveal
      model={revealModel}
      picture={pictureState}
      alt={artwork.alt}
      reactionChips={viewer.kind === 'guesser' ? reactionChipsFor(viewer.seat, 'regular') : null}
      reactions={reactions}
      roundRanking={buildDrawbluffRoundRanking({
        ...rankingInput,
        reveal: revealModel,
        pictureReactions: match.reactions,
      })}
      nextPress={
        screen.isHost
          ? {
              submit: commandSubmitKey('drawbluff-next', '继续', (actionKey) =>
                screen.submit(
                  '继续',
                  { type: 'drawbluff.picture.advance', ...fields },
                  { actionKey },
                ),
              ),
            }
          : null
      }
    />
  );
}
