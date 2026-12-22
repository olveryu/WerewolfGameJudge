import { DRAWBLUFF_ANSWER_MAX_LENGTH } from '@game-judge/game-engine/games/drawbluff/public';
import { type ReactNode, useId } from 'react';

import { useGroupHold } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { TextField } from '@/components/TextField';
import { RoomTaskFrame, useRoomTaskKeyboard } from '@/features/room/components/RoomTaskFrame';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { StageSettleCountdown } from '@/features/room/components/StageSettleCountdown';
import { SubmissionControls } from '@/features/room/components/SubmissionControls';
import { TESTIDS } from '@/testids';
import IconAlertCircleOutline from '~icons/ion/alert-circle-outline';
import IconCreateOutline from '~icons/ion/create-outline';
import IconEyeOutline from '~icons/ion/eye-outline';
import IconPeopleOutline from '~icons/ion/people-outline';

import { DrawbluffArtworkCard, type DrawbluffReactionScene } from './DrawbluffArtworkCard';
import type { DrawbluffPictureState } from './DrawbluffPictureFrame';
import { DrawbluffSubmittedFooter } from './DrawbluffSubmittedFooter';

/** The picture being guessed and who drew it, as the answer and vote screens show it. */
export interface DrawbluffArtwork {
  readonly artistSeat: number;
  readonly artistName: string;
  /** The image's accessible name (「1号 小雨的画」). */
  readonly alt: string;
  readonly picture: DrawbluffPictureState;
  readonly reactions: DrawbluffReactionScene;
}

/** This seat's submission once the projection lists it; `focus` after the viewer's own press. */
export interface DrawbluffSubmittedLine {
  readonly text: string;
  readonly focus: boolean;
  readonly onFocused: () => void;
}

export interface DrawbluffAnswerComposerProps {
  readonly value: string;
  readonly error: string | null;
  readonly onChange: (value: string) => void;
  readonly submitKey: SubmitKey;
}

export type DrawbluffAnswerTaskProps = {
  readonly artwork: DrawbluffArtwork;
  readonly deadlineAt: number | null;
} & (
  | {
      readonly viewer: 'guesser';
      /** The compact reaction chips in the caption. */
      readonly reactionChips: ReactNode;
      readonly answer:
        | { readonly kind: 'composing'; readonly composer: DrawbluffAnswerComposerProps }
        | {
            readonly kind: 'submitted';
            readonly line: DrawbluffSubmittedLine;
            readonly onEdit: () => void;
          };
    }
  | { readonly viewer: 'artist'; readonly prompt: string }
  | { readonly viewer: 'spectator' }
);

/**
 * Writing a fake answer for the current picture. A guesser sees whose picture it is (with the
 * reaction chips) and composes in the footer; the artist sees their own word over their picture;
 * a spectator watches. Footer only for the guesser.
 */
export function DrawbluffAnswerTask(props: DrawbluffAnswerTaskProps) {
  const { artwork } = props;
  const header =
    props.viewer === 'guesser' ? (
      <AnswerHeading />
    ) : props.viewer === 'artist' ? (
      <RoomTaskHeading
        icon={<IconPeopleOutline />}
        title="大家在给你的画编答案"
        content={props.prompt}
      />
    ) : (
      <RoomTaskHeading icon={<IconEyeOutline />} title="大家在编答案" />
    );
  const footer =
    props.viewer !== 'guesser' ? (
      <StageSettleCountdown deadlineAt={props.deadlineAt} />
    ) : props.answer.kind === 'submitted' ? (
      <>
        <DrawbluffSubmittedFooter
          title={`答案已交：${props.answer.line.text}`}
          testId={TESTIDS.drawbluffAnswerSubmitted}
          focus={props.answer.line.focus}
          onFocused={props.answer.line.onFocused}
        />
        <SubmissionControls
          deadlineAt={props.deadlineAt}
          editing={false}
          busy={false}
          editTestId={TESTIDS.drawbluffAnswerEdit}
          onEdit={props.answer.onEdit}
        />
      </>
    ) : (
      <AnswerComposer {...props.answer.composer} deadlineAt={props.deadlineAt} />
    );
  return (
    <RoomTaskFrame
      gameType="drawbluff"
      header={header}
      inset="wide"
      testId={TESTIDS.drawbluffAnswerTask}
      footer={footer}
    >
      <DrawbluffArtworkCard
        caption={
          props.viewer === 'artist'
            ? null
            : {
                seat: artwork.artistSeat,
                displayName: artwork.artistName,
                trailing: props.viewer === 'guesser' ? props.reactionChips : null,
              }
        }
        picture={artwork.picture}
        alt={artwork.alt}
        reactions={artwork.reactions}
      />
    </RoomTaskFrame>
  );
}

/**
 * The guesser's heading. It gives its room to the picture while the keyboard is open: the field
 * has focus then, and the heading returns as soon as the keyboard closes.
 */
function AnswerHeading() {
  const isKeyboardOpen = useRoomTaskKeyboard();
  return (
    <div className="drawbluff-answer-heading" data-keyboard={isKeyboardOpen || undefined}>
      <RoomTaskHeading icon={<IconCreateOutline />} title="这画的是什么？" />
    </div>
  );
}

/**
 * The footer composer: the error above the field, a visible label with the length count on its
 * row (the count is outside the label and hidden from assistive technology: `maxLength` already
 * states the limit), then the field and 提交.
 */
function AnswerComposer({
  value,
  error,
  onChange,
  submitKey,
  deadlineAt,
}: DrawbluffAnswerComposerProps & { readonly deadlineAt: number | null }) {
  const submitting = useGroupHold('画里有话答案', 'any');
  const fieldId = useId();
  const errorId = useId();
  return (
    <div className="drawbluff-composer">
      {error !== null && (
        <p
          id={errorId}
          className="drawbluff-composer-error"
          role="alert"
          data-testid={TESTIDS.drawbluffAnswerError}
        >
          <IconAlertCircleOutline aria-hidden />
          {error}
        </p>
      )}
      <div className="drawbluff-composer-label-row">
        <label htmlFor={fieldId}>编一个能骗到大家的答案</label>
        <span className="drawbluff-composer-count" aria-hidden="true">
          {`${value.length}/${DRAWBLUFF_ANSWER_MAX_LENGTH}`}
        </span>
      </div>
      <div className="drawbluff-composer-input-row">
        <TextField
          id={fieldId}
          data-testid={TESTIDS.drawbluffAnswerInput}
          value={value}
          maxLength={DRAWBLUFF_ANSWER_MAX_LENGTH}
          readOnly={submitting}
          invalid={error !== null}
          aria-describedby={error === null ? undefined : errorId}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
      <SubmissionControls
        deadlineAt={deadlineAt}
        editing
        busy={submitting}
        submitTestId={TESTIDS.drawbluffAnswerSubmit}
        disabled={value.trim().length === 0}
        submitKey={submitKey}
      />
    </div>
  );
}
