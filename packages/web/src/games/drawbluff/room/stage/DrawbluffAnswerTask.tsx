import { DRAWBLUFF_ANSWER_MAX_LENGTH } from '@game-judge/game-engine/games/drawbluff/public';
import { type ReactNode, useId } from 'react';

import { ActionArt } from '@/components/ActionArt';
import { InkIcon } from '@/components/InkIcon';
import { useGroupHold } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { TextField } from '@/components/TextField';
import { RoomTaskFrame, useRoomTaskKeyboard } from '@/features/room/components/RoomTaskFrame';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { SubmissionControls } from '@/features/room/components/SubmissionControls';
import { TESTIDS } from '@/testids';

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
  readonly finalizing?: boolean;
  readonly value: string;
  readonly error: string | null;
  readonly onChange: (value: string) => void;
  readonly submitKey: SubmitKey;
}

export type DrawbluffAnswerTaskProps = {
  readonly artwork: DrawbluffArtwork;
  readonly remainingSeconds: number | null;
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
            readonly editKey: SubmitKey;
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
      <AnswerHeading artist={artwork.artistName} />
    ) : props.viewer === 'artist' ? (
      <RoomTaskHeading
        icon={<ActionArt name="speech" />}
        title="大家在给你的画编答案"
        content={props.prompt}
      />
    ) : (
      <RoomTaskHeading
        artwork
        source={`${artwork.artistName}的画`}
        icon={<ActionArt name="eye" />}
        title="大家在编答案"
      />
    );
  const footer =
    props.viewer !== 'guesser' ? null : props.answer.kind === 'submitted' ? (
      <>
        <DrawbluffSubmittedFooter
          title={`已准备：${props.answer.line.text}`}
          testId={TESTIDS.drawbluffAnswerSubmitted}
          focus={props.answer.line.focus}
          onFocused={props.answer.line.onFocused}
        />
        <SubmissionControls
          remainingSeconds={props.remainingSeconds}
          editing={false}
          busy={false}
          editTestId={TESTIDS.drawbluffAnswerEdit}
          editKey={props.answer.editKey}
        />
      </>
    ) : (
      <AnswerComposer {...props.answer.composer} remainingSeconds={props.remainingSeconds} />
    );
  return (
    <RoomTaskFrame
      gameType="drawbluff"
      header={header}
      inset="wide"
      testId={TESTIDS.drawbluffAnswerTask}
      footer={footer && <AnswerFooter>{footer}</AnswerFooter>}
    >
      <div className="drawbluff-answer-paper">
        <DrawbluffArtworkCard
          gifts={props.viewer === 'guesser' ? props.reactionChips : null}
          picture={artwork.picture}
          alt={artwork.alt}
          reactions={artwork.reactions}
        />
      </div>
    </RoomTaskFrame>
  );
}

function AnswerFooter({ children }: { readonly children: ReactNode }) {
  const isKeyboardOpen = useRoomTaskKeyboard();
  return (
    <div className="drawbluff-answer-footer" data-keyboard={isKeyboardOpen || undefined}>
      {children}
    </div>
  );
}

/**
 * The guesser's heading. It gives its room to the picture while the keyboard is open: the field
 * has focus then, and the heading returns as soon as the keyboard closes.
 */
function AnswerHeading({ artist }: { readonly artist: string }) {
  const isKeyboardOpen = useRoomTaskKeyboard();
  return (
    <div className="drawbluff-answer-heading" data-keyboard={isKeyboardOpen || undefined}>
      <RoomTaskHeading
        artwork
        source={`${artist}的画`}
        icon={<ActionArt name="quill" />}
        title="编一个假答案"
      />
    </div>
  );
}

/** Keep the answer and its count together, including when the keyboard hides the heading. */
function AnswerComposer({
  finalizing,
  value,
  error,
  onChange,
  submitKey,
  remainingSeconds,
}: DrawbluffAnswerComposerProps & { readonly remainingSeconds: number | null }) {
  const submitting = useGroupHold('画里有话答案', 'any');
  const errorId = useId();
  return (
    <div className="drawbluff-composer" data-finalizing={finalizing || undefined}>
      {error !== null && (
        <p
          id={errorId}
          className="drawbluff-composer-error"
          role="alert"
          data-testid={TESTIDS.drawbluffAnswerError}
        >
          <InkIcon name="alert" />
          {error}
        </p>
      )}
      <SubmissionControls
        local
        finalizing={finalizing === true}
        remainingSeconds={remainingSeconds}
        editing
        busy={submitting}
        submitTestId={TESTIDS.drawbluffAnswerSubmit}
        disabled={value.trim().length === 0}
        submitKey={submitKey}
        inlineField={
          <TextField
            aria-label="编一个能骗到大家的答案"
            showCount
            data-testid={TESTIDS.drawbluffAnswerInput}
            value={value}
            maxLength={DRAWBLUFF_ANSWER_MAX_LENGTH}
            readOnly={submitting || remainingSeconds === 0}
            invalid={error !== null}
            aria-describedby={error === null ? undefined : errorId}
            onChange={(event) => onChange(event.target.value)}
          />
        }
      />
    </div>
  );
}
