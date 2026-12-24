import './roomControls.css';

import { IconButton } from '@/components/IconButton';
import { InkIcon } from '@/components/InkIcon';
import { TESTIDS } from '@/testids';

/**
 * Gallery pager: previous / next icon buttons, around an "N / M" position when `showPosition`.
 * Pure display state and callbacks; the game owns which page is shown.
 */
export function GalleryPagerControls({
  current,
  total,
  prevLabel,
  nextLabel,
  onPrev,
  onNext,
  testIdScope,
  showPosition,
}: {
  /** Current page, zero-based. */
  readonly current: number;
  readonly total: number;
  readonly prevLabel: string;
  readonly nextLabel: string;
  readonly onPrev: () => void;
  readonly onNext: () => void;
  /** Prefix of the pager test ids, unique per surface (a dialog pager can sit over a stage pager). */
  readonly testIdScope: string;
  /** Whether "N / M" is drawn; a surface whose heading already names the page passes false. */
  readonly showPosition: boolean;
}) {
  return (
    <div className="gallery-pager">
      <IconButton
        label={prevLabel}
        icon={<InkIcon name="back" />}
        disabled={current <= 0}
        onClick={onPrev}
        data-testid={TESTIDS.galleryPagerPrevButton(testIdScope)}
      />
      {showPosition && (
        <span
          className="gallery-pager-position"
          data-testid={TESTIDS.galleryPagerPosition(testIdScope)}
        >
          {current + 1} / {total}
        </span>
      )}
      <IconButton
        label={nextLabel}
        icon={<InkIcon name="next" />}
        disabled={current >= total - 1}
        onClick={onNext}
        data-testid={TESTIDS.galleryPagerNextButton(testIdScope)}
      />
    </div>
  );
}

/** The blocker of a disabled room action, printed directly under its button. */
export function DisabledReasonCaption({ reason }: { readonly reason: string }) {
  return <p className="disabled-reason-caption">{reason}</p>;
}
