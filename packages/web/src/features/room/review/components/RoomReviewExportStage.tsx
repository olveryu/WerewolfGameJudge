/**
 * The hidden export stage. While a capture runs it mounts the requested
 * pages offscreen in export mode — each in its own element with a ref —
 * measures them, waits until every drawing is decoded (or honestly
 * unavailable) and two frames have painted, then hands the capture handles
 * back once. A drawing that fails rejects the request: the export waits for
 * the reader's retry instead of capturing a hole.
 */
import { useEffect, useMemo, useRef, useState } from 'react';

import { TESTIDS } from '@/testids';

import { reviewPrintStyle } from '../paginateReviewFlow';
import { type ReviewExportGate, ReviewExportGateContext } from '../reviewAssetStore';
import type { RoomReviewDocument, RoomReviewPage } from '../types';
import { ReviewDocumentView } from './ReviewDocumentView';

export interface ReviewStagePageHandle {
  readonly element: HTMLElement;
  readonly height: number;
}

export interface ReviewStageRequest {
  readonly id: number;
  readonly document: RoomReviewDocument;
  readonly shareTitle: string;
  readonly groups: readonly (readonly number[])[];
  readonly resolve: (handles: ReadonlyMap<string, ReviewStagePageHandle>) => void;
  readonly reject: (error: Error) => void;
}

/** A drawing on a requested page failed; the export waits for the reader's retry. */
export class ReviewImageFailedError extends Error {
  constructor(blockId: string) {
    super(`Review image ${blockId} failed to load; export waits for a retry`);
    this.name = 'ReviewImageFailedError';
  }
}

interface StagedPage {
  readonly page: RoomReviewPage;
  readonly pageIndex: number;
}

function resolveStagedPages(
  document: RoomReviewDocument,
  pageIndexes: readonly number[],
): readonly StagedPage[] {
  return pageIndexes.map((pageIndex) => {
    const page = document.pages[pageIndex];
    if (page === undefined) {
      throw new Error(`[FAIL-FAST] Review ${document.fileStem} stage has no page ${pageIndex}`);
    }
    return { page, pageIndex };
  });
}

function imageBlockIds(stagedPages: readonly StagedPage[]): string[] {
  return stagedPages.flatMap(({ page }) =>
    page.blocks.flatMap((block, index) => (block.kind === 'image' ? [`${page.key}/${index}`] : [])),
  );
}

async function preparePage(element: HTMLElement) {
  const images = Array.from(element.querySelectorAll('img'), async (image) => {
    // The stage is outside the viewport, so a lazy landscape may never start loading.
    image.loading = 'eager';
    await image.decode();
  });
  await Promise.all([element.ownerDocument.fonts?.ready, ...images]);
}

export function RoomReviewExportStage({
  request,
  width,
}: {
  readonly request: ReviewStageRequest;
  readonly width: number;
}) {
  const { document, shareTitle, groups } = request;
  const nodesRef = useRef(new Map<string, HTMLElement>());
  const settledRef = useRef(false);
  const [imageStates, setImageStates] = useState<ReadonlyMap<string, 'ready' | 'failed'>>(
    new Map(),
  );
  const stagedPages = useMemo(
    () => groups.map((indexes) => resolveStagedPages(document, indexes)),
    [document, groups],
  );
  const expectedImages = useMemo(() => stagedPages.flatMap(imageBlockIds), [stagedPages]);
  const gate = useMemo<ReviewExportGate>(
    () => ({
      report: (blockId, status) =>
        setImageStates((current) =>
          current.get(blockId) === status ? current : new Map(current).set(blockId, status),
        ),
    }),
    [],
  );

  useEffect(() => {
    if (settledRef.current) return;
    const failed = expectedImages.find((blockId) => imageStates.get(blockId) === 'failed');
    if (failed !== undefined) {
      settledRef.current = true;
      request.reject(new ReviewImageFailedError(failed));
      return;
    }
    if (!expectedImages.every((blockId) => imageStates.get(blockId) === 'ready')) return;
    let cancelled = false;
    let frame = requestAnimationFrame(() => {
      Promise.all(Array.from(nodesRef.current.values(), preparePage)).then(
        () => {
          if (!cancelled) frame = requestAnimationFrame(measure);
        },
        (error: unknown) => {
          if (cancelled) return;
          settledRef.current = true;
          request.reject(new Error('Review illustration failed to load', { cause: error }));
        },
      );
    });
    function measure() {
      if (settledRef.current) return;
      settledRef.current = true;
      const handles = new Map<string, ReviewStagePageHandle>();
      for (const { page } of stagedPages.flat()) {
        const element = nodesRef.current.get(page.key);
        if (element === undefined) {
          request.reject(new Error(`[FAIL-FAST] Review stage page ${page.key} is not mounted`));
          return;
        }
        handles.set(page.key, { element, height: element.getBoundingClientRect().height });
      }
      request.resolve(handles);
    }
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [expectedImages, imageStates, request, stagedPages]);

  return (
    <div
      className="review-export-stage"
      aria-hidden
      inert
      style={{
        '--review-print-width': `${width}px`,
        '--space-micro': reviewPrintStyle.micro,
        '--space-tight': reviewPrintStyle.tight,
        '--space-small': reviewPrintStyle.small,
        '--space-medium': reviewPrintStyle.medium,
        '--space-large': reviewPrintStyle.large,
        '--border-width': reviewPrintStyle.border,
        '--border-width-thick': reviewPrintStyle.divider,
        '--font-secondary': reviewPrintStyle.caption,
        '--line-secondary': reviewPrintStyle.captionLine,
        '--font-body': reviewPrintStyle.body,
        '--line-body': reviewPrintStyle.bodyLine,
      }}
    >
      <ReviewExportGateContext value={gate}>
        {stagedPages.map((sheet) => (
          <div key={sheet[0]?.page.key} className="review-print-sheet">
            {sheet.map(({ page, pageIndex }) => {
              const { key } = page;
              return (
                <div
                  key={key}
                  ref={(node) => {
                    if (node === null) nodesRef.current.delete(key);
                    else nodesRef.current.set(key, node);
                  }}
                  className="review-print-page"
                  data-testid={TESTIDS.roomReviewStagePage(key)}
                >
                  <ReviewDocumentView
                    document={document}
                    pageIndex={pageIndex}
                    mode="export"
                    shareTitle={shareTitle}
                  />
                </div>
              );
            })}
          </div>
        ))}
      </ReviewExportGateContext>
    </div>
  );
}
