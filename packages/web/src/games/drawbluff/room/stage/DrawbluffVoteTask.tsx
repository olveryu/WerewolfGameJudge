import { type ReactNode, useEffect, useRef } from 'react';

import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import type { KeySpec } from '@/components/keyPress';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { StageSettleCountdown } from '@/features/room/components/StageSettleCountdown';
import { TESTIDS } from '@/testids';
import IconPeopleOutline from '~icons/ion/people-outline';
import IconSearchOutline from '~icons/ion/search-outline';

import type { DrawbluffArtwork } from './DrawbluffAnswerTask';
import { DrawbluffArtworkCard } from './DrawbluffArtworkCard';
import { DRAWBLUFF_STAGE_MAX_WIDTH } from './drawbluffStageLayout';
import { layoutVoteChoices } from './drawbluffVoteLayout';

export interface DrawbluffVoteChoice {
  readonly id: string;
  readonly label: string;
  /** This seat wrote it: shown 「你写的」 and not votable. */
  readonly isOwn: boolean;
}

/** A guesser's vote: it stays changeable until the settle countdown reveals the votes. */
export interface DrawbluffGuesserVote {
  /** The highlighted choice: the one being picked, else the vote already cast. */
  readonly selected: string | null;
  /** The vote already cast, null before the first one. */
  readonly cast: string | null;
  readonly onSelect: (choiceId: string) => void;
  readonly submitPress: KeySpec;
  /**
   * Set when this viewer's vote was just accepted: the key it pressed is disabled once the pick
   * and the cast vote agree, so focus moves to the voted choice (once, then `onCastFocused`).
   */
  readonly focusCast: boolean;
  readonly onCastFocused: () => void;
}

export type DrawbluffVoteTaskProps = {
  readonly artwork: DrawbluffArtwork;
  readonly choices: readonly DrawbluffVoteChoice[];
  /** Whole seconds left on the settle countdown (`useStageDeadline`); null while none is armed. */
  readonly countdownSeconds: number | null;
  /** The countdown's end: waiting, and the host's retry once overdue (`StageSettleRescue`). */
  readonly rescue: ReactNode;
} & (
  | {
      readonly viewer: 'guesser';
      readonly reactionChips: ReactNode;
      readonly vote: DrawbluffGuesserVote;
    }
  | { readonly viewer: 'artist'; readonly prompt: string }
  | { readonly viewer: 'spectator' }
);

/**
 * Finding the true word among the answers. A guesser picks on a two-column grid (engine order)
 * and confirms in the footer, then may 修改投票 until the settle countdown that starts once every
 * guesser has voted reveals the votes; the artist and a spectator read the same answers as a plain list
 * (they cannot vote, so nothing looks pressable). When the body runs short the picture shrinks to
 * its minimum first, then the choices scroll on their own.
 */
export function DrawbluffVoteTask(props: DrawbluffVoteTaskProps) {
  const { artwork } = props;
  const header =
    props.viewer === 'artist' ? (
      <RoomTaskHeading icon={<IconPeopleOutline />} title="大家在猜你的画" content={props.prompt} />
    ) : (
      <RoomTaskHeading icon={<IconSearchOutline />} title="找出真正的题目" />
    );
  const { countdownSeconds, rescue } = props;
  const vote = props.viewer === 'guesser' ? props.vote : null;
  const footer =
    countdownSeconds === null && rescue === null && vote === null ? null : (
      <>
        <StageSettleCountdown
          remainingSeconds={countdownSeconds}
          kind="投票"
          testId={TESTIDS.drawbluffVoteCountdown}
        />
        {rescue}
        {vote !== null && (
          <Button
            disabled={vote.selected === null || vote.selected === vote.cast}
            data-testid={TESTIDS.drawbluffVoteSubmit}
            {...vote.submitPress}
          >
            {vote.cast === null ? '确认选择' : '修改投票'}
          </Button>
        )}
      </>
    );
  return (
    <RoomTaskFrame
      gameType="drawbluff"
      header={header}
      maxWidth={DRAWBLUFF_STAGE_MAX_WIDTH}
      inset="wide"
      testId={TESTIDS.drawbluffVoteTask}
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
      <div className="drawbluff-vote-choices-scroll">
        {props.viewer === 'guesser' ? (
          <VoteGrid choices={props.choices} vote={props.vote} />
        ) : (
          <ul className="drawbluff-choice-list">
            {props.choices.map((choice) => (
              <li key={choice.id}>{choice.label}</li>
            ))}
          </ul>
        )}
      </div>
    </RoomTaskFrame>
  );
}

function VoteGrid({
  choices,
  vote,
}: {
  readonly choices: readonly DrawbluffVoteChoice[];
  readonly vote: DrawbluffGuesserVote;
}) {
  const castChoice = useRef<HTMLButtonElement>(null);
  const { focusCast, onCastFocused } = vote;
  // Waits for the projection: until the accepted vote is the cast one, the pick still differs.
  const castLanded = vote.cast !== null && vote.selected === vote.cast;
  useEffect(() => {
    if (!focusCast || !castLanded) return;
    const element = castChoice.current;
    if (element === null) throw new Error('[FAIL-FAST] drawbluff(vote): voted choice not mounted');
    element.focus();
    onCastFocused();
  }, [focusCast, castLanded, onCastFocused]);
  return (
    <DraftFieldset legend="选择真正的题目">
      <div className="drawbluff-choices">
        {layoutVoteChoices(choices).map(({ choice, span }) => (
          <div key={choice.id} className="drawbluff-choice-cell" data-width={span}>
            <Button
              variant="secondary"
              fullWidth
              data-testid={TESTIDS.drawbluffVoteChoice}
              ref={choice.id === vote.cast ? castChoice : undefined}
              pressed={vote.selected === choice.id}
              disabled={choice.isOwn}
              onClick={() => vote.onSelect(choice.id)}
            >
              <span className="drawbluff-choice-label">
                <span>{choice.label}</span>
                {choice.isOwn && <span className="drawbluff-choice-own">你写的</span>}
              </span>
            </Button>
          </div>
        ))}
      </div>
    </DraftFieldset>
  );
}
