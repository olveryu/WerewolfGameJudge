/** One entry of a relay gallery's chain: the step dot on a rail, the content and its byline. */

import './GalleryRelayEntry.css';

import type { ReactNode } from 'react';

import { Avatar } from '@/components/avatar/Avatar';
import { InkIcon } from '@/components/InkIcon';

import type { RelayLeg } from '../model/galleryRelay';

/**
 * One relay step of a gallery chain: its step number in a dot on the chain's rail, the game's
 * content, and a byline. Playback supplies timed content, review supplies settled content.
 */
export function GalleryRelayEntry({
  step,
  stepTotal,
  author,
  avatarSeed,
  form,
  missedHint,
  isCurrent,
  isLast,
  label,
  isMissing,
  content,
  testId,
  textTestId,
}: RelayLeg & {
  readonly isCurrent: boolean;
  readonly isLast: boolean;
  readonly isMissing: boolean;
  readonly content: ReactNode;
  readonly testId?: string;
  readonly textTestId?: string;
}) {
  return (
    <article
      className="gallery-relay-entry"
      data-current={isCurrent || undefined}
      data-last={isLast || undefined}
      data-tone={isMissing ? 'missed' : 'normal'}
      data-form={form}
      data-opening={(step === 1 && !isMissing) || undefined}
      data-testid={testId}
    >
      <span className="visually-hidden">{`第 ${step} / ${stepTotal} 棒，${author}`}</span>
      <span className="gallery-relay-entry-dot" aria-hidden>
        {step}
      </span>
      <div className="gallery-relay-entry-body">
        <p className="gallery-relay-entry-byline">
          <Avatar userId={avatarSeed} avatarUrl={null} size={22} />
          <bdi className="gallery-relay-entry-author" aria-hidden>
            {author}
          </bdi>
          <InkIcon name={form === 'drawing' ? 'picture' : 'brush'} />
          <span className="gallery-relay-entry-label">{label}</span>
          {isCurrent && <span>当前棒</span>}
        </p>
        {form === 'drawing' && !isMissing ? (
          <div className="gallery-relay-drawing">{content}</div>
        ) : (
          <p className="gallery-relay-text" data-testid={textTestId}>
            {content}
            {missedHint && <small>{missedHint}</small>}
          </p>
        )}
        {form === 'passage' && step === stepTotal && (
          <div className="gallery-relay-end">
            <InkIcon name="book" />
            本篇完
          </div>
        )}
      </div>
    </article>
  );
}
