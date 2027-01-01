import { Button } from '@/components/Button';
import { InkIcon } from '@/components/InkIcon';

import { GalleryPagerControls } from './RoomControls';

export function GalleryBrowseControls({
  current,
  total,
  onChange,
  onShare,
  shareLabel,
  shareTestId,
  prevLabel,
  nextLabel,
  testIdScope,
}: {
  readonly current: number;
  readonly total: number;
  readonly onChange: (index: number) => void;
  readonly onShare: () => void;
  readonly shareLabel: string;
  readonly shareTestId: string;
  readonly prevLabel: string;
  readonly nextLabel: string;
  readonly testIdScope: string;
}) {
  return (
    <div className="gallery-browse-controls">
      <Button variant="secondary" onClick={onShare} data-testid={shareTestId}>
        <InkIcon name="share" />
        {shareLabel}
      </Button>
      <GalleryPagerControls
        current={current}
        total={total}
        prevLabel={prevLabel}
        nextLabel={nextLabel}
        onPrev={() => onChange(current - 1)}
        onNext={() => onChange(current + 1)}
        testIdScope={testIdScope}
        showPosition={false}
      />
    </div>
  );
}
