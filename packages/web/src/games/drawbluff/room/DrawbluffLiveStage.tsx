import './stage/drawbluffStage.css';

import { getBotSeats } from '@game-judge/game-engine/games/drawbluff/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';
import { useCallback, useEffect, useReducer, useState } from 'react';

import { DrawingReactionChips } from '@/features/drawing/components/DrawingReactionChips';
import type { DrawingDraft } from '@/features/drawing/model/drawing';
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
import {
  notifyStaticDrawing,
  prepareDrawingArchive,
} from '@/features/drawing/services/drawingArchive';
import { SubmissionControls } from '@/features/room/components/SubmissionControls';
import { WorkCollection } from '@/features/room/components/WorkCollection';
import { WorkEditor } from '@/features/room/components/WorkEditor';
import { useLocalDrawing, useLocalText } from '@/features/room/hooks/useLocalWork';
import { usePickerLifetime } from '@/features/room/hooks/usePickerLifetime';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { toRankingAvatar } from '@/features/room/model/rankingAvatar';
import { workScope } from '@/features/room/services/localWork';
import { ApiError } from '@/platform/http/ApiError';
import { showDismissAlert } from '@/utils/alertPresets';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

import {
  requireOwnPrompt,
  requireOwnVote,
  requireOwnWordChoices,
} from '../model/drawbluffOwnSubmissions';
import { buildDrawbluffFinalRanking, buildDrawbluffRoundRanking } from '../model/drawbluffRanking';
import { requireSeatPlayer } from '../model/drawbluffSeats';
import type { DrawbluffMedia } from '../services/drawbluffMedia';
import { drawbluffRenderer } from '../services/drawbluffMedia';
import type { DrawbluffRoomScreenState } from './hooks/useDrawbluffRoomState';
import { DrawbluffAnswerTask, type DrawbluffArtwork } from './stage/DrawbluffAnswerTask';
import { DrawbluffDrawingTask } from './stage/DrawbluffDrawingTask';
import { DrawbluffEnded } from './stage/DrawbluffEnded';
import type { DrawbluffPictureState } from './stage/DrawbluffPictureFrame';
import { DrawbluffReveal } from './stage/DrawbluffReveal';
import {
  buildDrawbluffRevealModel,
  type DrawbluffPerson,
  drawbluffResult,
} from './stage/drawbluffRevealModel';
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
 * picture's writing → voting → reveal (the key below remounts per picture, stage and seat, while
 * the loaded picture and the per-seat drafts live here). It picks one stage component per
 * `match.stage` and viewer and hands it only what that stage reads.
 */
export function DrawbluffRoundStage({
  screen,
  media,
}: {
  readonly screen: DrawbluffRoomScreenState;
  readonly media: DrawbluffMedia;
}) {
  const [inputs] = useState(() => new Map<number | null, SeatDrawing>());
  const [picture, setPicture] = useState<Picture | null>(null);
  const match = screen.state.match;
  const scope = workScope(
    'drawbluff',
    screen.roomId,
    screen.userId,
    screen.state.gameSequence,
    match?.round ?? null,
    match?.pictureIndex ?? null,
    match?.stage ?? null,
  );
  const stage = (
    <DrawbluffLiveStage
      scope={scope}
      key={`${match?.pictureIndex}:${match?.stage}:${match?.collecting ? 'collect' : screen.effectiveSeat}`}
      screen={screen}
      media={media}
      inputs={inputs}
      picture={picture}
      setPicture={setPicture}
    />
  );
  const seat = screen.effectiveSeat;
  if (
    seat === null ||
    !match ||
    match.collecting ||
    (match.stage !== 'drawing' &&
      !(match.stage === 'writing' && match.currentPicture?.artistSeat !== seat))
  )
    return stage;
  return (
    <WorkEditor key={scope + seat} slot={scope + seat}>
      {stage}
    </WorkEditor>
  );
}

function DrawbluffLiveStage({
  screen,
  media,
  inputs,
  scope,
  picture,
  setPicture,
}: {
  readonly screen: DrawbluffRoomScreenState;
  readonly media: DrawbluffMedia;
  readonly inputs: Map<number | null, SeatDrawing>;
  readonly scope: string;
  readonly picture: Picture | null;
  readonly setPicture: (picture: Picture) => void;
}) {
  const { match } = screen.state;
  const editingSeat = match?.collecting ? null : screen.effectiveSeat;
  const localDrawing = useLocalDrawing(
    scope,
    match?.stage === 'drawing' ? editingSeat : null,
    editingSeat !== null &&
      screen.remainingSeconds !== 0 &&
      !match?.submittedDrawingSeats.includes(editingSeat),
  );
  const localAnswer = useLocalText(
    scope,
    match?.stage === 'writing' && match.currentPicture?.artistSeat !== editingSeat
      ? editingSeat
      : null,
    editingSeat !== null &&
      screen.remainingSeconds !== 0 &&
      !match?.submittedAnswerSeats.includes(editingSeat),
  );
  const { draft, updateDraft, persistElement, snapshot } = useSeatDrawingDraft(
    inputs,
    screen.effectiveSeat,
    localDrawing,
  );
  const [tool, setTool] = useState<DrawingTool>('brush');
  const [color, setColor] = useState<DrawingColor>(DRAWING_PALETTE[0].value);
  const [width, setWidth] = useState<DrawingWidth>(DRAWING_WIDTHS[1]);
  const [answer, setAnswer] = useState(() => localAnswer?.initial.text ?? '');
  const { isCurrentPicker: isActive } = usePickerLifetime(screen.userId);
  const [selected, setSelected] = useState<string | null>(null);
  // Set when this viewer's own answer or vote was accepted: the result line takes focus once.
  const [focusResult, setFocusResult] = useState(false);
  const clearFocusResult = useCallback(() => setFocusResult(false), []);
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
        disabled={screen.remainingSeconds === 0}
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

  const uploadDrawing = (
    seat: number,
    controlledSeat: number | null,
    elements: DrawingDraft['elements'],
  ): Promise<boolean> =>
    screen.submitSequence('提交画作', { actionKey: null }, async (step) => {
      let submissionId: string | undefined;
      const reserved = await step(
        '预留画作',
        {
          type: 'drawbluff.drawing.reserve',
          gameSequence: fields.gameSequence,
          round: fields.round,
        },
        {
          controlledSeat,
          onCommitted: (state) => {
            submissionId = state.match?.privatePictures.find((item) => item.artistSeat === seat)
              ?.reservation?.submissionId;
          },
        },
      );
      if (!reserved || !isActive()) return false;
      if (!submissionId)
        throw new Error(
          `[FAIL-FAST] drawbluff(drawing): seat ${seat} reservation missing from command receipt`,
        );
      const currentReservation = () => {
        const snapshot = screen.session.getSnapshot();
        if (!isActive() || snapshot.phase !== 'ready') return null;
        const state = snapshot.room.state;
        if (
          state.gameSequence !== fields.gameSequence ||
          state.match?.stage !== 'drawing' ||
          state.match.round !== fields.round
        )
          return null;
        const reservation = state.match.privatePictures.find(
          (item) => item.artistSeat === seat,
        )?.reservation;
        if (!reservation)
          throw new Error(
            `[FAIL-FAST] drawbluff(drawing): seat ${seat} reservation missing from room snapshot`,
          );
        return reservation.submissionId;
      };
      if (currentReservation() !== submissionId) return false;
      const png = await prepareDrawingArchive({
        game: 'drawbluff',
        roomCode: screen.roomCode,
        submissionId,
        controlledSeat,
        elements,
        render: drawbluffRenderer.renderDrawing,
        deadlineAt: match.deadlineAt,
        active: () => currentReservation() === submissionId,
      });
      if (!png || currentReservation() !== submissionId) return false;
      const result = await media.uploadDrawing(screen.roomCode, submissionId, png, controlledSeat);
      if (result.kind !== 'committed' || result.outcome.kind !== 'success')
        throw new Error(
          `[FAIL-FAST] drawbluff(drawing): seat ${seat} upload rejected: ${result.kind === 'rejected' ? result.reason : result.outcome.reason}`,
        );
      const committed = result.snapshot.state.match;
      if (!committed) throw new Error('Drawbluff drawing receipt is missing the match');
      const confirmed =
        'artworks' in committed
          ? committed.artworks.find(
              (item) => item.artistSeat === seat && item.reservation?.submissionId === submissionId,
            )?.media?.replay
          : committed.privatePictures.find(
              (item) => item.artistSeat === seat && item.reservation?.submissionId === submissionId,
            )?.hasReplay;
      if (!confirmed) notifyStaticDrawing();
      return true;
    });
  const stage = match.stage;
  const finalizing =
    stage === 'drawing'
      ? match.submittedDrawingSeats.length === match.seats.length
      : stage === 'writing' && match.submittedAnswerSeats.length === match.seats.length - 1;
  const ready = (value: boolean, actionKey: string | null) => {
    if (value && stage === 'drawing' && !drawbluffRenderer.hasVisibleInk(snapshot().elements)) {
      showDismissAlert('画布还是空白', '请先画出内容再完成编辑。');
      return Promise.resolve(false);
    }
    if (stage !== 'drawing' && stage !== 'writing') throw new Error('Unexpected creative task');
    return screen.submit(
      value ? '完成编辑' : '继续编辑',
      { type: 'drawbluff.task.ready', ...fields, stage, ready: value },
      { actionKey, controlledSeat: screen.controlledSeat },
    );
  };
  if (match.collecting && (stage === 'drawing' || stage === 'writing')) {
    const seats = match.seats.filter(
      (value) => stage === 'drawing' || value !== match.currentPicture?.artistSeat,
    );
    return (
      <WorkCollection
        live={screen.shellModel.connection.status.kind === 'live'}
        scope={scope}
        seats={seats}
        received={stage === 'drawing' ? match.submittedDrawingSeats : match.submittedAnswerSeats}
        mine={screen.mySeat}
        bots={screen.isHost ? getBotSeats(screen.state.roster) : []}
        skip={
          screen.isHost
            ? (target, actionKey) =>
                screen.submit(
                  '跳过本次作品',
                  { type: 'drawbluff.task.skip', ...fields, stage, seat: target },
                  { actionKey },
                )
            : null
        }
        upload={(target, controlledSeat, work) => {
          if (work.kind === 'drawing' && drawbluffRenderer.hasVisibleInk(work.elements))
            return uploadDrawing(target, controlledSeat, work.elements);
          return screen.submit(
            '收取作品',
            work.kind === 'text' && work.text.trim()
              ? { type: 'drawbluff.answer.submit', ...fields, text: work.text.trim() }
              : { type: 'drawbluff.task.empty', ...fields, stage },
            { actionKey: null, controlledSeat },
          );
        }}
      />
    );
  }
  if (match.stage === 'drawing') {
    if (seat === null) return <DrawbluffWaiting state={{ kind: 'spectatingDrawing' }} />;
    if (match.submittedDrawingSeats.includes(seat) && !finalizing)
      return (
        <DrawbluffWaiting
          state={{ kind: 'drawn' }}
          footer={
            <SubmissionControls
              remainingSeconds={screen.remainingSeconds}
              editing={false}
              busy={false}
              editKey={commandSubmitKey('drawbluff-edit', '继续编辑', (key) => ready(false, key))}
            />
          }
        />
      );
    return (
      <DrawbluffDrawingTask
        finalizing={finalizing}
        prompt={requireOwnPrompt(match, seat)}
        elements={draft.elements}
        tool={tool}
        color={color}
        width={width}
        painter={drawbluffRenderer.painter}
        remainingSeconds={screen.remainingSeconds}
        submitKey={commandSubmitKey('drawbluff-submit', '完成编辑', (key) => ready(true, key))}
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

  const rankingInput = {
    match,
    viewModel: screen.viewModel,
    seats: screen.shellModel.seats.source,
  };
  if (match.stage === 'ended') {
    return (
      <DrawbluffEnded
        config={screen.state.config}
        hasPictures={match.history.length > 0}
        {...buildDrawbluffFinalRanking(rankingInput)}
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
  // A guesser sends one reaction per picture, across writing, voting and reveal.
  const reactionChipsFor = (guesser: number) => {
    const sent = match.reactions[guesser] ?? null;
    return (
      <DrawingReactionChips
        size="regular"
        counts={
          match.stage === 'reveal' ? countDrawingReactions(Object.values(match.reactions)) : null
        }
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
  const submittedLine = (text: string) => ({
    text,
    focus: focusResult,
    onFocused: clearFocusResult,
  });

  if (match.stage === 'writing') {
    if (viewer.kind === 'artist')
      return (
        <DrawbluffAnswerTask
          remainingSeconds={screen.remainingSeconds}
          artwork={artwork}
          viewer="artist"
          prompt={viewer.prompt}
        />
      );
    if (viewer.kind === 'spectator')
      return (
        <DrawbluffAnswerTask
          remainingSeconds={screen.remainingSeconds}
          artwork={artwork}
          viewer="spectator"
        />
      );
    return (
      <DrawbluffAnswerTask
        remainingSeconds={screen.remainingSeconds}
        artwork={artwork}
        viewer="guesser"
        reactionChips={reactionChipsFor(viewer.seat)}
        answer={
          match.submittedAnswerSeats.includes(viewer.seat) && !finalizing
            ? {
                kind: 'submitted',
                line: submittedLine(answer),
                editKey: commandSubmitKey('drawbluff-edit', '继续编辑', (key) => ready(false, key)),
              }
            : {
                kind: 'composing',
                composer: {
                  value: answer,
                  error: null,
                  finalizing,
                  onChange: (value) => {
                    if (screen.remainingSeconds === 0) return;
                    localAnswer?.save({ kind: 'text', text: value });
                    setAnswer(value);
                  },
                  submitKey: commandSubmitKey('drawbluff-submit', '完成编辑', (key) =>
                    ready(true, key),
                  ),
                },
              }
        }
      />
    );
  }

  if (match.stage === 'voting') {
    const choices = match.choices.map((choice) => ({
      id: choice.id,
      label: choice.text,
      isOwn: seat !== null && choice.ownSeats.includes(seat),
    }));
    if (viewer.kind === 'artist')
      return (
        <DrawbluffVoteTask
          remainingSeconds={screen.remainingSeconds}
          artwork={artwork}
          choices={choices}
          viewer="artist"
          prompt={viewer.prompt}
        />
      );
    if (viewer.kind === 'spectator' || !match.ownVoterSeats.includes(viewer.seat))
      return (
        <DrawbluffVoteTask
          remainingSeconds={screen.remainingSeconds}
          artwork={artwork}
          choices={choices}
          viewer="spectator"
        />
      );
    const submitVote = async (actionKey: string) => {
      // 确认选择 is disabled until a choice is selected; a press without one is a bug.
      if (selected === null)
        throw new Error(
          `[FAIL-FAST] drawbluff(vote): seat ${viewer.seat} confirmed picture ${match.pictureIndex} without a choice`,
        );
      const accepted = await screen.submit(
        '确认选择',
        { type: 'drawbluff.vote.submit', ...fields, optionId: selected },
        { controlledSeat: screen.controlledSeat, actionKey },
      );
      if (accepted && isActive()) {
        setSelected(null);
        setFocusResult(true);
      }
      return accepted;
    };
    return (
      <DrawbluffVoteTask
        remainingSeconds={screen.remainingSeconds}
        artwork={artwork}
        choices={choices}
        viewer="guesser"
        reactionChips={reactionChipsFor(viewer.seat)}
        vote={{
          line: match.submittedVoteSeats.includes(viewer.seat)
            ? submittedLine(requireOwnVote(match, viewer.seat))
            : null,
          confirmed: match.votes.find((vote) => vote.seat === viewer.seat)?.optionId ?? null,
          selected,
          onSelect: setSelected,
          submitPress: { submit: commandSubmitKey('drawbluff-submit', '确认选择', submitVote) },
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
      result={drawbluffResult(revealModel, match.gains)}
      picture={pictureState}
      alt={artwork.alt}
      reactionChips={viewer.kind === 'guesser' ? reactionChipsFor(viewer.seat) : null}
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
