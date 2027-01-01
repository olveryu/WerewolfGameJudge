/**
 * The in-room review dialog: the shared room dialog frame printing the
 * review page edge to edge, a pager for multi-page documents, and the
 * share controls. It owns no export state — the controls arrive resolved.
 */
import { Button } from '@/components/Button';
import { InkIcon } from '@/components/InkIcon';
import type { SubmitKey } from '@/components/keyPress';
import { PanelDialog } from '@/components/PanelDialog';
import { useOverlayContent } from '@/components/useOverlayContent';
import {
  DisabledReasonCaption,
  GalleryPagerControls,
} from '@/features/room/components/RoomControls';
import { TESTIDS } from '@/testids';

import { REVIEW_TITLE } from '../reviewCopy';
import type { RoomReviewDocument } from '../types';
import { ReviewDocumentView } from './ReviewDocumentView';

/** The share area of the dialog, resolved from permission, drawings and the export state. */
export type RoomReviewShareControls =
  /** This viewer may read but not export. */
  | { readonly kind: 'denied'; readonly reason: string }
  /** A drawing failed; the export waits for the reader's retry. */
  | { readonly kind: 'blocked'; readonly reason: string }
  /**
   * The share keys (a key group: busy while their own share runs, held while the other runs or
   * the pages are captured in the background). They stay mounted through a share, so focus stays.
   */
  | {
      readonly kind: 'available';
      readonly shareAllKey: SubmitKey;
      /** Shares the selected page or all parts of its relay work; null without a subset. */
      readonly sharePageKey: SubmitKey | null;
      readonly pagePreparing: boolean;
      readonly retryPage: boolean;
      /** The background capture's progress, drawn on the held share key; null when not capturing. */
      readonly preparing: string | null;
      /** The running share's progress (capture, upload, the platform sheet); null when none runs. */
      readonly status: string | null;
      /** Stops waiting on a share run that waits on capture or upload; null otherwise. */
      readonly onCancel: (() => void) | null;
    };

const REVIEW_SHARE_LABEL = '保存／分享图片';

function shareAllLabel(pageCount: number): string {
  return pageCount === 1 ? REVIEW_SHARE_LABEL : '分享整局';
}

function ShareControls({
  controls,
  pageCount,
  unit,
}: {
  readonly controls: RoomReviewShareControls;
  readonly pageCount: number;
  readonly unit: string | undefined;
}) {
  const label = unit ? '分享整局' : shareAllLabel(pageCount);
  switch (controls.kind) {
    case 'denied':
    case 'blocked':
      return (
        <div>
          <Button disabled data-testid={TESTIDS.roomReviewShareButton} fullWidth>
            {label}
          </Button>
          <DisabledReasonCaption reason={controls.reason} />
        </div>
      );
    case 'available':
      return (
        <div className="review-share">
          {controls.status !== null && (
            <div className="review-share-run">
              <p className="review-share-status" role="status">
                {controls.status}
              </p>
              {controls.onCancel !== null && (
                <Button variant="ghost" size="sm" onClick={controls.onCancel}>
                  取消
                </Button>
              )}
            </div>
          )}
          <div className="review-share-ready">
            {controls.sharePageKey !== null && (
              <Button
                variant="secondary"
                submit={controls.sharePageKey}
                disabled={controls.pagePreparing}
                data-testid={TESTIDS.roomReviewSharePageButton}
              >
                {controls.retryPage
                  ? `重新生成本${unit ?? '页'}`
                  : unit
                    ? `分享本${unit}`
                    : '仅分享本页'}
              </Button>
            )}
            <Button submit={controls.shareAllKey} data-testid={TESTIDS.roomReviewShareButton}>
              {controls.preparing ?? (
                <>
                  <InkIcon name="share" />
                  {label}
                </>
              )}
            </Button>
          </div>
        </div>
      );
  }
}

/** The page the dialog shows; null while the review is closed. */
export interface RoomReviewDialogView {
  readonly document: RoomReviewDocument;
  readonly pageIndex: number;
  readonly shareControls: RoomReviewShareControls;
}

/** Always rendered: open while there is a view, and it leaves showing the page it showed. */
export function RoomReviewDialog({
  view,
  onPageChange,
  onClose,
}: {
  readonly view: RoomReviewDialogView | null;
  readonly onPageChange: (pageIndex: number) => void;
  readonly onClose: () => void;
}) {
  const shown = useOverlayContent(view);
  if (shown.content === null) return null;
  const { document, pageIndex, shareControls } = shown.content;
  const pageCount = document.pages.length;
  const page = document.pages[pageIndex];
  if (page === undefined) {
    throw new Error(`[FAIL-FAST] Review dialog has no page ${pageIndex}`);
  }
  return (
    <PanelDialog
      height={document.presentation === 'journal' ? 'full' : 'expandable'}
      unsavedChanges={null}
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      title={REVIEW_TITLE}
      {...(page.label === null ? {} : { subtitle: page.label })}
      testId={TESTIDS.roomReviewDialog}
      isContentFlush
      {...(document.nightReport ? { footerInset: 'flush' as const } : {})}
      onClose={onClose}
      footer={
        <>
          {pageCount > 1 && (
            <GalleryPagerControls
              current={pageIndex}
              total={pageCount}
              prevLabel="上一页"
              nextLabel="下一页"
              onPrev={() => onPageChange(pageIndex - 1)}
              onNext={() => onPageChange(pageIndex + 1)}
              testIdScope={TESTIDS.roomReviewDialog}
              showPosition
            />
          )}
          <ShareControls controls={shareControls} pageCount={pageCount} unit={page.relay?.unit} />
        </>
      }
    >
      <ReviewDocumentView key={page.key} document={document} pageIndex={pageIndex} mode="screen" />
    </PanelDialog>
  );
}
