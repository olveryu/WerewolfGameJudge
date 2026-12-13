import {
  DRAWBLUFF_REASONS,
  type DrawbluffMatchView,
  type DrawbluffView,
} from '@game-judge/game-engine/games/drawbluff/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';
import { useEffect, useReducer, useState } from 'react';

import {
  DRAWING_PALETTE,
  DRAWING_WIDTHS,
  type DrawingColor,
  type DrawingTool,
  type DrawingWidth,
  isDrawingColor,
} from '@/features/drawing/model/drawing';
import type { DrawingReaction } from '@/features/drawing/model/drawingReactions';
import {
  type DrawingTaskInput,
  useSeatDrawingDraft,
} from '@/features/drawing/model/useSeatDrawingDraft';
import type { DrawingMediaTransport } from '@/features/drawing/services/createDrawingMediaTransport';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { ApiError } from '@/platform/http/ApiError';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

import { buildDrawbluffFinalRanking, buildDrawbluffRoundRanking } from '../model/drawbluffRanking';
import { drawbluffRenderer } from '../services/drawbluffMedia';
import { DrawbluffStage, type DrawbluffViewer } from './DrawbluffStage';
import type { DrawbluffRoomScreenState } from './hooks/useDrawbluffRoomState';
import { DrawbluffWaiting } from './stage/DrawbluffWaiting';
import { DrawbluffWordSelectTask } from './stage/DrawbluffWordSelectTask';

type Picture = { readonly entryId: string; readonly uri: string };

export function DrawbluffRoundStage({
  screen,
  media,
}: {
  readonly screen: DrawbluffRoomScreenState;
  readonly media: DrawingMediaTransport<DrawbluffView>;
}) {
  const [inputs] = useState(() => new Map<number | null, DrawingTaskInput>());
  const [answers] = useState(() => new Map<string, string>());
  const [picture, setPicture] = useState<Picture | null>(null);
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
}: {
  readonly screen: DrawbluffRoomScreenState;
  readonly media: DrawingMediaTransport<DrawbluffView>;
  readonly inputs: Map<number | null, DrawingTaskInput>;
  readonly answers: Map<string, string>;
  readonly picture: Picture | null;
  readonly setPicture: (picture: Picture) => void;
}) {
  const { match } = screen.state;
  const { draft, updateDraft, persistElement } = useSeatDrawingDraft(inputs, screen.effectiveSeat);
  const [tool, setTool] = useState<DrawingTool>('brush');
  const [color, setColor] = useState<DrawingColor>(DRAWING_PALETTE[0].value);
  const [width, setWidth] = useState<DrawingWidth>(DRAWING_WIDTHS[1]);
  const answerKey = `${match?.pictureIndex}:${screen.effectiveSeat}`;
  const [answer, setAnswer] = useState(() => answers.get(answerKey) ?? '');
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [failedPicture, setFailedPicture] = useState<{
    readonly entryId: string;
    readonly kind: 'expired' | 'failed';
  } | null>(null);
  const [pictureAttempt, retryPicture] = useReducer((attempt: number) => attempt + 1, 0);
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
  if (match.stage === 'waitingWords') return <DrawbluffWaiting state={{ kind: 'dealing' }} />;
  if (match.stage === 'wordError') {
    if (match.wordError === null)
      throw new Error('[FAIL-FAST] drawbluff(wordSelect): word error stage without a reason');
    return <DrawbluffWaiting state={{ kind: 'dealFailed', reason: match.wordError }} />;
  }
  if (match.stage === 'wordSelect') {
    const seat = screen.effectiveSeat;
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

  const seat = screen.effectiveSeat;
  const privatePicture = match.privatePictures.find((item) => item.artistSeat === seat);
  const artistSeat = match.currentPicture?.artistSeat ?? null;
  const isArtist = seat !== null && seat === artistSeat;
  const viewer: DrawbluffViewer =
    seat === null ? 'spectator' : isArtist ? 'artist' : screen.isHost ? 'host' : 'player';
  const name = (playerSeat: number) => {
    const displayName = screen.viewModel.seats.find(
      (item) => item.seat === playerSeat,
    )?.displayName;
    return displayName === undefined
      ? formatSeat(playerSeat)
      : `${formatSeat(playerSeat)} ${displayName}`;
  };
  const submitted =
    seat !== null &&
    (match.stage === 'drawing'
      ? match.submittedDrawingSeats.includes(seat)
      : match.stage === 'writing'
        ? match.submittedAnswerSeats.includes(seat)
        : match.stage === 'voting'
          ? match.submittedVoteSeats.includes(seat)
          : false);
  const fields = {
    gameSequence: screen.state.gameSequence,
    round: match.round,
    pictureIndex: match.pictureIndex,
  };
  const truth = match.choices.find((choice) => choice.isTruth === true);
  const rankingInput = {
    match,
    viewModel: screen.viewModel,
    effectiveSeat: seat,
    seats: screen.shellModel.seats.source,
  };
  const ranking = buildDrawbluffFinalRanking(rankingInput);
  const roundRanking = match.stage === 'reveal' ? buildDrawbluffRoundRanking(rankingInput) : null;

  // The whole reserve → render → upload is one room submission: the room's key group stays held
  // until it settles (the drawing freezes meanwhile), and only the projection marks it submitted.
  const submitDrawing = (actionKey: string): Promise<boolean> => {
    // The drawing key renders only for a seated viewer; a press without a seat is a bug.
    if (seat === null) throw new Error('[FAIL-FAST] drawbluff(drawing): submitted without a seat');
    return screen.submitSequence('提交画作', { actionKey }, async (step) => {
      const reserved = await step(
        '预留画作',
        {
          type: 'drawbluff.drawing.reserve',
          gameSequence: fields.gameSequence,
          round: fields.round,
        },
        { controlledSeat: screen.controlledSeat },
      );
      if (!reserved) return false;
      const snapshot = screen.session.getSnapshot();
      if (snapshot.phase !== 'ready')
        throw new Error(
          `[FAIL-FAST] drawbluff(drawing): seat ${seat} room became unavailable after reservation`,
        );
      const reservation = snapshot.room.state.match?.privatePictures.find(
        (item) => item.artistSeat === seat,
      )?.reservation;
      if (reservation === undefined || reservation === null)
        throw new Error(
          `[FAIL-FAST] drawbluff(drawing): seat ${seat} reservation missing from room snapshot`,
        );
      const png = await drawbluffRenderer.renderDrawing(draft.elements);
      const result = await media.uploadDrawing(
        screen.roomCode,
        reservation.submissionId,
        png,
        screen.controlledSeat,
      );
      if (result.kind !== 'committed' || result.outcome.kind !== 'success')
        throw new Error(
          `[FAIL-FAST] drawbluff(drawing): seat ${seat} upload rejected: ${result.kind === 'rejected' ? result.reason : result.outcome.reason}`,
        );
      return true;
    });
  };

  const submit = (actionKey: string) => {
    if (match.stage === 'drawing') {
      return submitDrawing(actionKey);
    } else if (match.stage === 'writing') {
      return screen.submit(
        '提交答案',
        { type: 'drawbluff.answer.submit', ...fields, text: answer.trim() },
        {
          controlledSeat: screen.controlledSeat,
          actionKey,
          durable: true,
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
    } else if (match.stage === 'voting') {
      const optionId = selected[0];
      if (optionId !== undefined)
        return screen.submit(
          '确认选择',
          { type: 'drawbluff.vote.submit', ...fields, optionId },
          { controlledSeat: screen.controlledSeat, actionKey, durable: true },
        );
    }
    throw new Error(`[FAIL-FAST] drawbluff(stage): no submittable action in ${match.stage}`);
  };

  const reactionPress = (reaction: DrawingReaction) => ({
    submit: commandSubmitKey(`drawbluff-reaction-${reaction}`, '送出互动', (actionKey) =>
      screen.submit(
        '送出互动',
        { type: 'drawbluff.reaction.submit', ...fields, reaction },
        { controlledSeat: screen.controlledSeat, actionKey },
      ),
    ),
  });
  const reaction = seat === null ? null : (match.reactions[seat] ?? null);
  const pictureUri = picture !== null && picture.entryId === entryId ? picture.uri : null;
  const allReactions = match.history.flatMap((item) => Object.values(item.reactions));
  const reactionSummary = `画作互动：鲜花 ${allReactions.filter((item) => item === 'flower').length} · 鸡蛋 ${allReactions.filter((item) => item === 'egg').length} · 番茄 ${allReactions.filter((item) => item === 'tomato').length}`;
  return (
    <DrawbluffStage
      phase={match.stage}
      viewer={viewer}
      isHost={screen.isHost}
      pictureDataUri={pictureUri}
      pictureError={
        pictureUri === null && failedPicture?.entryId === entryId ? failedPicture.kind : null
      }
      onRetryPicture={() => {
        setFailedPicture(null);
        retryPicture();
      }}
      prompt={match.stage === 'reveal' ? (truth?.text ?? '') : (privatePicture?.prompt ?? '')}
      artistName={artistSeat === null ? '画手' : name(artistSeat)}
      pictureNumber={match.pictureIndex + 1}
      pictureCount={match.pictureCount}
      choices={match.choices.map((choice) => ({
        id: choice.id,
        label: choice.text,
        isOwn: seat !== null && choice.ownSeats.includes(seat),
      }))}
      revealLines={[
        ...(match.stage === 'reveal'
          ? match.choices.flatMap((choice) =>
              choice.authorSeat === null
                ? []
                : [`「${choice.text}」由 ${name(choice.authorSeat)} 编写`],
            )
          : []),
        ...match.votes.map((vote) => {
          const choice = match.choices.find((item) => item.id === vote.optionId);
          if (choice === undefined)
            throw new Error(
              `[FAIL-FAST] drawbluff(reveal): picture ${match.pictureIndex} seat ${vote.seat} voted for missing choice ${vote.optionId}`,
            );
          return `${name(vote.seat)} 选择了「${choice.text}」${choice.isTruth ? '（正确）' : ''}`;
        }),
      ]}
      ranking={ranking}
      roundRanking={roundRanking}
      reactionSummary={reactionSummary}
      reaction={reaction}
      reactionsBySeat={match.reactions}
      reactionSeats={screen.viewModel.seats.map((item) => ({
        seat: item.seat,
        displayName: name(item.seat),
      }))}
      submitted={submitted}
      answer={answer}
      answerError={answerError}
      selected={selected}
      elements={draft.elements}
      tool={tool}
      color={color}
      width={width}
      painter={drawbluffRenderer.painter}
      onAnswerChange={(value) => {
        answers.set(answerKey, value);
        setAnswer(value);
        setAnswerError(null);
      }}
      onSelect={(value) => setSelected([value])}
      reactionPress={reactionPress}
      submitPress={{ submit: commandSubmitKey('drawbluff-submit', '提交', submit) }}
      nextPress={{
        submit: commandSubmitKey('drawbluff-next', '继续', (actionKey) =>
          screen.submit('继续', { type: 'drawbluff.picture.advance', ...fields }, { actionKey }),
        ),
      }}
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
}

/** A seated viewer at word choice always has their dealt words; a missing record is a projection bug. */
function requireOwnWordChoices(match: DrawbluffMatchView, seat: number) {
  const choices = match.privateWordChoices.find((entry) => entry.seat === seat);
  if (choices === undefined)
    throw new Error(`[FAIL-FAST] drawbluff(wordSelect): seat ${seat} has no dealt words`);
  return choices;
}
