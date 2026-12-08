/**
 * The visible lifecycle of a share run while the review dialog is closed:
 * a share started in the dialog that is still running after it closes.
 * Preparing and uploading are honest spinners — neither reports
 * progress, so no number is invented; the
 * capturing phase shows the capture's real count. Cancelling detaches
 * the wait without killing the background capture.
 */
import './review.css';

import { AlertDialog } from '@/components/AlertDialog';
import { Spinner } from '@/components/Spinner';
import { useOverlayContent } from '@/components/useOverlayContent';
import { TESTIDS } from '@/testids';

import type { RoomReviewShareRun } from '../useRoomReviewExport';

/** One status line for a run, shared by the modal and the dialog footer. */
export function formatReviewShareRun(run: RoomReviewShareRun): string {
  switch (run.phase) {
    case 'preparing':
      return '正在准备…';
    case 'capturing':
      return `正在生成 ${run.done}/${run.total}`;
    case 'uploading':
      return '正在上传…';
  }
}

export function RoomReviewProgressModal({
  run,
  onCancel,
}: {
  /** The running share; null closes the dialog (the last state stays while it exits). */
  readonly run: RoomReviewShareRun | null;
  readonly onCancel: () => void;
}) {
  const shown = useOverlayContent(run);
  if (shown.content === null) return null;
  const shownRun = shown.content;
  const status = formatReviewShareRun(shownRun);
  return (
    <AlertDialog
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      title="分享战报"
      titleHidden
      media={<Spinner label={status} size="lg" />}
      actions={{
        kind: 'keys',
        keys: {
          kind: 'dismiss',
          size: 'md',
          dismiss: { label: '取消', 'aria-label': '取消分享', onPress: onCancel },
        },
      }}
      onDismiss={onCancel}
      size="sm"
      testIds={{ content: TESTIDS.roomReviewProgress }}
    >
      <p className="review-progress-status">{status}</p>
      {shownRun.phase === 'capturing' && shownRun.total > 0 && (
        <progress className="review-progress-bar" value={shownRun.done} max={shownRun.total} />
      )}
    </AlertDialog>
  );
}
