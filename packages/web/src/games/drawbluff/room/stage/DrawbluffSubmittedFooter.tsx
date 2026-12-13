import { useEffect, useRef } from 'react';

import { RoomWaitingCard } from '@/features/room/components/RoomWaitingCard';

/**
 * The footer once this seat's answer or vote is in: the shared inline card naming what was sent.
 * The key that held focus unmounts when this replaces it, so right after the viewer's own accepted
 * submission (`focus`) focus moves here and a screen reader reads the line. The wrapper is only a
 * programmatic focus target (tabIndex -1, outside the Tab order) and carries no live region: the
 * focus move is the announcement, and a seat seen already-submitted (another device, a taken-over
 * seat) is not news to announce.
 */
export function DrawbluffSubmittedFooter({
  title,
  testId,
  focus,
  onFocused,
}: {
  readonly title: string;
  readonly testId: string;
  readonly focus: boolean;
  readonly onFocused: () => void;
}) {
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focus) return;
    const element = target.current;
    if (element === null) throw new Error('[FAIL-FAST] drawbluff(stage): result line not mounted');
    element.focus();
    onFocused();
  }, [focus, onFocused]);
  return (
    <div ref={target} tabIndex={-1} className="drawbluff-submitted">
      <RoomWaitingCard variant="inline" title={title} testId={testId} />
    </div>
  );
}
