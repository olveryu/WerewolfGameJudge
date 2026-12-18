import { DRAWBLUFF_ANSWER_MAX_LENGTH } from '@game-judge/game-engine/games/drawbluff/public';
import { type ReactNode, useId } from 'react';

import { useGroupHold } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { ReadyToggleButton } from '@/components/ReadyToggleButton';
import { TextField } from '@/components/TextField';
import { ReadyCountdownStatus } from '@/features/room/components/ReadyCountdownStatus';
import { RoomTaskFrame, useRoomTaskKeyboard } from '@/features/room/components/RoomTaskFrame';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { TESTIDS } from '@/testids';
import IconAlertCircleOutline from '~icons/ion/alert-circle-outline';
import IconCreateOutline from '~icons/ion/create-outline';
import IconEyeOutline from '~icons/ion/eye-outline';
import IconPeopleOutline from '~icons/ion/people-outline';

import { DrawbluffArtworkCard, type DrawbluffReactionScene } from './DrawbluffArtworkCard';
import type { DrawbluffPictureState } from './DrawbluffPictureFrame';
import { DRAWBLUFF_STAGE_MAX_WIDTH } from './drawbluffStageLayout';

/** The picture being guessed and who drew it, as the answer and vote screens show it. */
export interface DrawbluffArtwork {
  readonly artistSeat: number;
  readonly artistName: string;
  /** The image's accessible name (「1号 小雨的画」). */
  readonly alt: string;
  readonly picture: DrawbluffPictureState;
  readonly reactions: DrawbluffReactionScene;
}

export interface DrawbluffAnswerComposerProps {
  /** The draft, or once marked done the answer as the room holds it. */
  readonly value: string;
  readonly error: string | null;
  readonly onChange: (value: string) => void;
  /**
   * 「完成编辑」 sends the answer (checked then: a duplicate is refused); 「继续编辑」 takes it back
   * until every guesser is done and the 5 s settle countdown ends.
   */
  readonly isReady: boolean;
  /** Every guesser done: the settle countdown's deadline, or null while someone still writes. */
  readonly deadlineAt: number | null;
  /** The countdown ran out: the answers are being shuffled and nothing changes any more. */
  readonly isExpired: boolean;
  readonly submit: SubmitKey;
}

export type DrawbluffAnswerTaskProps = { readonly artwork: DrawbluffArtwork } & (
  | {
      readonly viewer: 'guesser';
      /** The compact reaction chips in the caption. */
      readonly reactionChips: ReactNode;
      readonly composer: DrawbluffAnswerComposerProps;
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
  const footer = props.viewer !== 'guesser' ? null : <AnswerComposer {...props.composer} />;
  return (
    <RoomTaskFrame
      gameType="drawbluff"
      header={header}
      maxWidth={DRAWBLUFF_STAGE_MAX_WIDTH}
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
 * The footer composer: the error above the field, the shared countdown or waiting line, a visible
 * label with the length count on its row (the count is outside the label and hidden from assistive
 * technology: `maxLength` already states the limit), then the field and the ready key. Marked
 * done, the field is read-only and shows the answer the room holds.
 */
function AnswerComposer({
  value,
  error,
  onChange,
  isReady,
  deadlineAt,
  isExpired,
  submit,
}: DrawbluffAnswerComposerProps) {
  const submitting = useGroupHold('画里有话答案', 'any');
  const fieldId = useId();
  const errorId = useId();
  return (
    <div className="drawbluff-composer">
      <ReadyCountdownStatus
        isReady={isReady}
        deadlineAt={deadlineAt}
        waitingTitle={`答案已交：${value.trim()}`}
        waitingTestId={TESTIDS.drawbluffAnswerSubmitted}
      />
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
          readOnly={submitting || isReady || isExpired}
          invalid={error !== null}
          aria-describedby={error === null ? undefined : errorId}
          onChange={(event) => onChange(event.target.value)}
        />
        <ReadyToggleButton
          isReady={isReady}
          submit={submit}
          disabled={isExpired || (!isReady && value.trim().length === 0)}
          data-testid={TESTIDS.drawbluffAnswerSubmit}
        >
          {isReady ? '继续编辑' : '完成编辑'}
        </ReadyToggleButton>
      </div>
    </div>
  );
}
