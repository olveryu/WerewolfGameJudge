import type { ReactNode } from 'react';

import { ActionArt } from '@/components/ActionArt';
import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import type { KeySpec } from '@/components/keyPress';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { TESTIDS } from '@/testids';

import type { DrawbluffArtwork, DrawbluffSubmittedLine } from './DrawbluffAnswerTask';
import { DrawbluffArtworkCard } from './DrawbluffArtworkCard';
import { DrawbluffSubmittedFooter } from './DrawbluffSubmittedFooter';
import { layoutVoteChoices } from './drawbluffVoteLayout';

export interface DrawbluffVoteChoice {
  readonly id: string;
  readonly label: string;
  /** This seat wrote it: shown 「你写的」 and not votable. */
  readonly isOwn: boolean;
}

export type DrawbluffVoteTaskProps = {
  readonly remainingSeconds: number | null;
  readonly artwork: DrawbluffArtwork;
  readonly choices: readonly DrawbluffVoteChoice[];
} & (
  | {
      readonly viewer: 'guesser';
      readonly reactionChips: ReactNode;
      readonly vote: {
        readonly confirmed: string | null;
        readonly line: DrawbluffSubmittedLine | null;
        readonly selected: string | null;
        readonly onSelect: (choiceId: string) => void;
        readonly submitPress: KeySpec;
      };
    }
  | { readonly viewer: 'artist'; readonly prompt: string }
  | { readonly viewer: 'spectator' }
);

/**
 * Finding the true word among the answers. A guesser picks on a two-column grid (engine order)
 * and confirms in the footer; the artist and a spectator read the same answers as a plain list
 * (they cannot vote, so nothing looks pressable). When the body runs short the picture shrinks to
 * its minimum first, then the choices scroll on their own.
 */
export function DrawbluffVoteTask(props: DrawbluffVoteTaskProps) {
  const { artwork } = props;
  const header =
    props.viewer === 'artist' ? (
      <RoomTaskHeading
        icon={<ActionArt name="speech" />}
        title="大家在猜你的画"
        content={props.prompt}
      />
    ) : (
      <RoomTaskHeading icon={<ActionArt name="lens" />} title="找出真正的题目" />
    );
  const vote = props.viewer === 'guesser' ? props.vote : null;
  const expired = props.remainingSeconds === 0;
  const footer =
    vote === null ? null : vote.line !== null &&
      (vote.selected === null || vote.selected === vote.confirmed) ? (
      <DrawbluffSubmittedFooter
        title={`已投：${vote.line.text}`}
        testId={TESTIDS.drawbluffVoteSubmitted}
        focus={vote.line.focus}
        onFocused={vote.line.onFocused}
      />
    ) : (
      <Button
        data-testid={TESTIDS.drawbluffVoteSubmit}
        disabled={expired || vote.selected === null}
        {...vote.submitPress}
      >
        {vote.line === null ? '确认选择' : '确认改票'}
      </Button>
    );
  return (
    <RoomTaskFrame
      gameType="drawbluff"
      header={header}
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
          <VoteGrid choices={props.choices} vote={props.vote} expired={expired} />
        ) : (
          <ul className="drawbluff-choice-list">
            {props.choices.map((choice, index) => (
              <li key={choice.id}>
                <span className="drawbluff-ticket" aria-hidden data-number={index + 1} />
                {choice.label}
              </li>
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
  expired,
}: {
  readonly expired: boolean;
  readonly choices: readonly DrawbluffVoteChoice[];
  readonly vote: Extract<DrawbluffVoteTaskProps, { viewer: 'guesser' }>['vote'];
}) {
  return (
    <DraftFieldset legend="选择真正的题目">
      <div className="drawbluff-choices">
        {layoutVoteChoices(choices).map(({ choice, span }, index) => (
          <div key={choice.id} className="drawbluff-choice-cell" data-width={span}>
            <Button
              variant="secondary"
              cell="regular"
              fullWidth
              data-testid={TESTIDS.drawbluffVoteChoice}
              pressed={(vote.selected ?? vote.confirmed) === choice.id}
              disabled={expired || choice.isOwn}
              onClick={() => vote.onSelect(choice.id)}
            >
              <span className="drawbluff-ticket" aria-hidden data-number={index + 1} />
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
