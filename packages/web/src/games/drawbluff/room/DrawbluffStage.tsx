import './DrawbluffStage.css';

import { DRAWBLUFF_ANSWER_MAX_LENGTH } from '@game-judge/game-engine/games/drawbluff/public';

import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { useGroupHold } from '@/components/keyGroup';
import type { KeySpec } from '@/components/keyPress';
import { HeadingsUnderTitle, PlacedHeading } from '@/components/SectionHeading';
import { TextField } from '@/components/TextField';
import { DrawingCanvas } from '@/features/drawing/components/DrawingCanvas';
import { DrawingReactionChips } from '@/features/drawing/components/DrawingReactionChips';
import { DrawingReactionEffects } from '@/features/drawing/components/DrawingReactionEffects';
import { DrawingToolbar } from '@/features/drawing/components/DrawingToolbar';
import {
  DRAWING_PALETTE,
  DRAWING_WIDTHS,
  type DrawingColor,
  type DrawingElement,
  type DrawingPoint,
  type DrawingTool,
  type DrawingWidth,
} from '@/features/drawing/model/drawing';
import {
  DRAWING_REACTION_TYPES,
  type DrawingReaction,
} from '@/features/drawing/model/drawingReactions';
import type { DrawingPainter } from '@/features/drawing/services/createDrawingRenderer';
import {
  RoomRanking,
  type RoomRankingRoundRow,
  type RoomRankingRow,
} from '@/features/room/components/RoomRanking';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { RoomViewerNotice } from '@/features/room/components/RoomViewerNotice';
import { TESTIDS } from '@/testids';
import IconTrophyOutline from '~icons/ion/trophy-outline';

function revealRanking(
  rows: readonly RoomRankingRoundRow[] | null,
): readonly RoomRankingRoundRow[] {
  if (rows === null)
    throw new Error('[FAIL-FAST] ranking(drawbluff:round): reveal without round ranking');
  return rows;
}

export type DrawbluffPhase = 'drawing' | 'writing' | 'voting' | 'reveal' | 'ended';
export type DrawbluffViewer = 'host' | 'player' | 'artist' | 'spectator';

interface DrawbluffStageProps {
  readonly phase: DrawbluffPhase;
  readonly viewer: DrawbluffViewer;
  readonly isHost: boolean;
  readonly pictureDataUri: string | null | undefined;
  readonly pictureError: 'expired' | 'failed' | null;
  readonly onRetryPicture: () => void;
  readonly prompt: string;
  readonly artistName: string;
  readonly pictureNumber: number;
  readonly pictureCount: number;
  readonly choices: readonly {
    readonly id: string;
    readonly label: string;
    readonly isOwn: boolean;
  }[];
  readonly revealLines: readonly string[];
  readonly ranking: readonly RoomRankingRow[];
  /** This picture's board, set while the answer is revealed and null otherwise. */
  readonly roundRanking: readonly RoomRankingRoundRow[] | null;
  readonly reactionSummary: string;
  readonly reaction: DrawingReaction | null;
  readonly reactionsBySeat: Readonly<Record<number, DrawingReaction>>;
  readonly reactionSeats: readonly { readonly seat: number; readonly displayName: string }[];
  readonly submitted: boolean;
  readonly answer: string;
  readonly answerError: string | null;
  readonly selected: readonly string[];
  readonly elements: readonly DrawingElement[];
  readonly tool: DrawingTool;
  readonly color: DrawingColor;
  readonly width: DrawingWidth;
  readonly painter: DrawingPainter;
  readonly onAnswerChange: (answer: string) => void;
  readonly onSelect: (answer: string) => void;
  readonly reactionPress: (reaction: DrawingReaction) => KeySpec;
  readonly submitPress: KeySpec;
  readonly nextPress: KeySpec;
  readonly onToolChange: (tool: DrawingTool) => void;
  readonly onColorChange: (color: string) => void;
  readonly onWidthChange: (width: number) => void;
  readonly onElementComplete: (element: DrawingElement) => void;
  readonly onElementChange: (element: DrawingElement) => void;
  readonly onFill: (point: DrawingPoint) => void;
  readonly onUndo: () => void;
  readonly onClear: () => void;
}

/** Game-owned presentation; the preview and future room adapter supply its state and actions. */
export function DrawbluffStage(props: DrawbluffStageProps) {
  const submitting = useGroupHold('画里有话答案', 'any');
  // The drawing is not a DraftFieldset field: it freezes while its submission holds the room.
  const drawingInFlight = useGroupHold('画里有话作画', 'any');
  const isObserver = props.viewer === 'spectator';
  const isArtist = props.viewer === 'artist';
  const mayAnswer = !isObserver && !isArtist;
  const mayChoose = !isObserver && !isArtist;
  const canAct = !props.submitted && !isObserver;
  const canReact = !isObserver && !isArtist && props.reaction === null;

  return (
    <div className="drawbluff-stage">
      {props.phase === 'drawing' ? (
        <>
          <PlacedHeading className="drawbluff-stage-heading">画出你的题目</PlacedHeading>
          {isObserver ? (
            <p>大家正在作画，等待所有人完成。</p>
          ) : (
            <>
              <p className="drawbluff-prompt">{props.prompt}</p>
              <p>不要在画里写出题目。</p>
            </>
          )}
        </>
      ) : props.phase !== 'ended' ? (
        <>
          <PlacedHeading className="drawbluff-stage-heading">
            {props.phase === 'writing'
              ? '这画的是什么？'
              : props.phase === 'voting'
                ? '找出真正的题目'
                : '答案揭晓'}
          </PlacedHeading>
          <p>
            {props.artistName}的画 · 第 {props.pictureNumber} / {props.pictureCount} 张
          </p>
        </>
      ) : (
        <RoomTaskHeading icon={<IconTrophyOutline />} title="本局结束" />
      )}

      {props.phase !== 'ended' && (
        <div className="drawbluff-artwork">
          {props.phase !== 'drawing' && typeof props.pictureDataUri === 'string' ? (
            <img src={props.pictureDataUri} alt={`${props.artistName}的画`} />
          ) : props.phase !== 'drawing' && props.pictureDataUri === null ? (
            props.pictureError !== null ? (
              <div role="alert">
                <p>{props.pictureError === 'expired' ? '画作已过期。' : '画作加载失败。'}</p>
                {props.pictureError === 'failed' && (
                  <Button onClick={props.onRetryPicture}>重试</Button>
                )}
              </div>
            ) : (
              <p role="status">正在加载画作…</p>
            )
          ) : (
            <DrawingCanvas
              elements={props.elements}
              tool={props.tool}
              color={props.color}
              strokeWidth={props.width}
              isEnabled={props.phase === 'drawing' && canAct && !drawingInFlight}
              onElementChange={props.onElementChange}
              onElementComplete={props.onElementComplete}
              onFill={props.onFill}
              painter={props.painter}
              testId="drawbluff-canvas"
              ariaLabel={props.phase === 'drawing' ? '我的画布' : `${props.artistName}的画`}
            />
          )}
          {props.phase !== 'drawing' && (
            <DrawingReactionEffects
              key={props.pictureNumber}
              reactionsBySeat={props.reactionsBySeat}
              seats={props.reactionSeats}
            />
          )}
        </div>
      )}

      {props.phase !== 'drawing' && props.phase !== 'ended' && (
        <DrawingReactionChips
          size="regular"
          choices={DRAWING_REACTION_TYPES.map((kind) => ({
            kind,
            selected: props.reaction === kind,
            press: { ...props.reactionPress(kind), disabled: !canReact },
          }))}
        />
      )}

      {props.phase === 'drawing' && !isObserver && !props.submitted && (
        <>
          <DrawingToolbar
            tool={props.tool}
            color={props.color}
            strokeWidth={props.width}
            canUndo={props.elements.length > 0}
            disabled={drawingInFlight}
            palette={DRAWING_PALETTE}
            widths={DRAWING_WIDTHS}
            onToolChange={props.onToolChange}
            onColorChange={props.onColorChange}
            onWidthChange={props.onWidthChange}
            onUndo={props.onUndo}
            onClear={props.onClear}
          />
          <Button {...props.submitPress}>完成作画</Button>
        </>
      )}

      {props.phase === 'writing' && mayAnswer && !props.submitted && (
        <>
          <label htmlFor="drawbluff-answer">编一个能骗到大家的答案</label>
          <TextField
            id="drawbluff-answer"
            value={props.answer}
            maxLength={DRAWBLUFF_ANSWER_MAX_LENGTH}
            readOnly={submitting}
            invalid={props.answerError !== null}
            aria-describedby={props.answerError === null ? undefined : 'drawbluff-answer-error'}
            onChange={(event) => props.onAnswerChange(event.target.value)}
          />
          {props.answerError !== null && (
            <p id="drawbluff-answer-error" role="alert">
              {props.answerError}
            </p>
          )}
          <Button disabled={props.answer.trim().length === 0} {...props.submitPress}>
            提交答案
          </Button>
        </>
      )}

      {props.phase === 'voting' && (
        <>
          <DraftFieldset legend="选择真正的题目">
            <div className="drawbluff-choices">
              {props.choices.map((choice) => (
                <Button
                  key={choice.id}
                  variant="secondary"
                  pressed={props.selected.includes(choice.id)}
                  disabled={!mayChoose || props.submitted || choice.isOwn}
                  onClick={() => props.onSelect(choice.id)}
                >
                  {choice.label}
                </Button>
              ))}
            </div>
          </DraftFieldset>
          {mayChoose && !props.submitted && (
            <Button disabled={props.selected.length === 0} {...props.submitPress}>
              确认选择
            </Button>
          )}
        </>
      )}

      {props.phase === 'reveal' && (
        <>
          <p className="drawbluff-prompt">真正的题目：{props.prompt}</p>
          {props.revealLines.map((line) => (
            <p key={line}>{line}</p>
          ))}
          <HeadingsUnderTitle>
            <RoomRanking kind="round" title="本张得分" rows={revealRanking(props.roundRanking)} />
          </HeadingsUnderTitle>
          {props.isHost ? (
            <Button {...props.nextPress}>继续</Button>
          ) : (
            <RoomViewerNotice testId={TESTIDS.drawbluffViewerNotice}>等待房主继续</RoomViewerNotice>
          )}
        </>
      )}
      {isArtist && (props.phase === 'writing' || props.phase === 'voting') && (
        <p>你的题目：{props.prompt}</p>
      )}

      {props.phase === 'ended' && (
        <>
          <HeadingsUnderTitle>
            <RoomRanking kind="final" title="最终排名" rows={props.ranking} />
          </HeadingsUnderTitle>
          <p>{props.reactionSummary}</p>
        </>
      )}

      {props.phase !== 'reveal' &&
        props.phase !== 'ended' &&
        (props.submitted ||
          isObserver ||
          (isArtist && (props.phase === 'writing' || props.phase === 'voting'))) && (
          <p role="status">{props.submitted ? '已完成，等待其他玩家。' : '等待其他玩家完成。'}</p>
        )}
    </div>
  );
}
