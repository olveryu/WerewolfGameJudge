/** The one line a non-host reads while the host drives a shared reveal (「等待房主继续」). */

import './RoomViewerNotice.css';

import { InkIcon } from '@/components/InkIcon';

export function RoomViewerNotice({
  children,
  testId,
}: {
  readonly children: string;
  readonly testId: string;
}) {
  return (
    <p className="room-viewer-notice" data-testid={testId}>
      <InkIcon name="eye" />
      {children}
    </p>
  );
}
