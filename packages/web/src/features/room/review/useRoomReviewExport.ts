/**
 * useRoomReviewExport — the one review export flow every game shares:
 * readiness → capture → hand-off → outcome, implemented once.
 *
 * - Cache: ordered sheets per selection, scoped by room, viewer, page width, share
 *   title and the serialized document — everything a page's pixels
 *   follow from. Any change starts a new, empty scope.
 * - Concurrency: one capture job per scope at a time; callers join it and
 *   capture whatever is still missing afterwards.
 * - Capture: the mini program captures each page band by band (its
 *   web-view overflows on a whole tall element); every other platform
 *   captures the whole page. This is the only platform branch of capture.
 * - Pre-capture: the dialog captures while the reader looks, so a tap
 *   hands the images to the share sheet within the tap's activation.
 * - Run: preparing → capturing n/N → (mini program) uploading. Cancel
 *   detaches the waiting UI only: a capture keeps running and still fills
 *   the cache; an upload already sent completes, but its preview no
 *   longer opens.
 */

import { canonicalJson } from '@game-judge/game-engine/platform/protocol/canonicalJson';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { toast } from '@/components/AppToaster';
import { resolvePanelDialogWidth } from '@/components/sheetSize';
import {
  captureElementPngBase64,
  captureElementSegmentedPngBase64,
  type CaptureProgress,
  planCaptureBands,
  SEGMENTED_CAPTURE_BAND_HEIGHT_PX,
} from '@/features/room/services/captureElementPng';
import {
  previewUploadedImages,
  type ShareImage,
  shareImagesBase64,
  uploadShareImages,
} from '@/features/room/services/shareImage';
import { useViewportWidth } from '@/theme/windowClass';
import { handleError } from '@/utils/errorPipeline';
import { isAbortError } from '@/utils/errorUtils';
import { roomScreenLog } from '@/utils/logger';
import { isMiniProgram } from '@/utils/miniProgram';

import {
  ReviewImageFailedError,
  type ReviewStagePageHandle,
  type ReviewStageRequest,
} from './components/RoomReviewExportStage';
import { REVIEW_UPLOAD_MAX_BASE64 } from './reportTheme';
import { layoutReviewSheets } from './reviewSheets';
import { serializeReviewDocument } from './serializeReviewDocument';
import type { RoomReviewDocument, RoomReviewPage } from './types';

/** The visible lifecycle of one share run. */
export type RoomReviewShareRun =
  | { readonly phase: 'preparing' }
  | { readonly phase: 'capturing'; readonly done: number; readonly total: number }
  | { readonly phase: 'uploading' };

/** Whether a set of pages can be handed off right away. */
export type RoomReviewExportReadiness =
  | { readonly kind: 'ready'; readonly images: readonly ShareImage[] }
  | { readonly kind: 'capturing'; readonly progress: CaptureProgress | null }
  /** Not captured and no capture running: a background capture may start. */
  | { readonly kind: 'idle' }
  /** The background capture failed (not on a drawing): only a share run retries, with feedback. */
  | { readonly kind: 'failed' };

export interface RoomReviewExport {
  /** The hidden stage's request while a capture runs. */
  readonly stageRequest: ReviewStageRequest | null;
  /** Logical page width, equal to the dialog's printed page. */
  readonly pageWidth: number;
  /** The visible run; null while none runs or once the platform share sheet took over. */
  readonly run: RoomReviewShareRun | null;
  /** A share run is active, the platform share sheet included. */
  readonly isSharing: boolean;
  readonly readiness: (pageIndexes: readonly number[]) => RoomReviewExportReadiness;
  /** Starts a background capture of the pages; no feedback, no hand-off. */
  readonly prepare: (pageIndexes: readonly number[], retry?: boolean) => void;
  /** Captures what is missing, then hands the pages to the platform. */
  readonly share: (pageIndexes: readonly number[]) => Promise<void>;
  readonly cancel: () => void;
}

/**
 * The imperative cache of one scope. Render never reads it: what the UI
 * shows (cached pages, a running capture) is mirrored into React state.
 */
interface CaptureScope {
  readonly instance: symbol;
  readonly key: string;
  readonly shareTitle: string;
  readonly pages: Map<string, readonly ShareImage[]>;
  job: Promise<void> | null;
  /** A background capture failed for a reason other than a drawing: only a tap retries. */
  readonly failedSelections: Set<string>;
}

type RunPhase = 'preparing' | 'uploading' | 'handingOff';

function pageAt(document: RoomReviewDocument, pageIndex: number): RoomReviewPage {
  const page = document.pages[pageIndex];
  if (page === undefined) {
    throw new Error(`[FAIL-FAST] Review ${document.fileStem} has no page ${pageIndex}`);
  }
  return page;
}

function selectionKey(indexes: readonly number[]): string {
  if (!indexes.length) throw new Error('[FAIL-FAST] Empty review selection');
  return indexes.join(',');
}

/** Ordered reading pages of one work, independent of which continuation was opened. */
export function workIndexes(document: RoomReviewDocument, source: number): number[] {
  const work = pageAt(document, source).relay;
  return work
    ? document.pages.flatMap((page, index) => (page.relay?.key === work.key ? [index] : []))
    : [source];
}

function shareFiles(
  document: RoomReviewDocument,
  indexes: readonly number[],
  images: readonly string[],
): ShareImage[] {
  const whole = indexes.length === document.pages.length;
  const [first] = indexes;
  if (first === undefined) throw new Error('[FAIL-FAST] Empty review selection');
  const filename = whole ? `${document.fileStem}.png` : reviewImageFilename(document, first);
  return images.map((base64, index) => ({
    base64,
    filename:
      images.length === 1
        ? filename
        : filename.replace(
            /\.png$/,
            `-${whole ? 'all' : 'part'}${String(index + 1).padStart(String(images.length).length, '0')}.png`,
          ),
  }));
}

/** `${fileStem}.png` for a single page; `${fileStem}-p<n>.png` per page of a longer document. */
export function reviewImageFilename(document: RoomReviewDocument, pageIndex: number): string {
  if (document.pages.length === 1) return `${document.fileStem}.png`;
  const ordinal = String(pageIndex + 1).padStart(String(document.pages.length).length, '0');
  return `${document.fileStem}-p${ordinal}.png`;
}

function createAbortError(): Error {
  const error = new Error('Review export stage closed before capture');
  error.name = 'AbortError';
  return error;
}

function reportCaptureFailure(error: unknown): void {
  const isImageFailure = error instanceof ReviewImageFailedError;
  handleError(error, {
    label: '生成战报截图',
    logger: roomScreenLog,
    feedback: 'toast',
    alertMessage: isImageFailure
      ? '有图片加载失败，请在复盘中点击图片重试'
      : '无法生成战报截图，请重试',
    isExpected: () => isImageFailure,
  });
}

export function useRoomReviewExport({
  roomId,
  userId,
  shareTitle,
  document,
}: {
  readonly roomId: string;
  readonly userId: string;
  /** `formatReviewShareTitle` of the room: the image masthead and the share sheet title. */
  readonly shareTitle: string;
  /** The document this viewer may export; null when there is none or sharing is not allowed. */
  readonly document: RoomReviewDocument | null;
}): RoomReviewExport {
  const pageWidth = resolvePanelDialogWidth(useViewportWidth());
  const scopeKey =
    document === null
      ? null
      : canonicalJson({
          roomId,
          userId,
          pageWidth,
          shareTitle,
          document: serializeReviewDocument(document),
        });
  const scope = useMemo<CaptureScope | null>(
    () =>
      scopeKey === null
        ? null
        : {
            key: scopeKey,
            instance: Symbol(),
            shareTitle,
            pages: new Map(),
            job: null,
            failedSelections: new Set<string>(),
          },
    [scopeKey, shareTitle],
  );
  const [stage, setStageRequest] = useState<
    (ReviewStageRequest & { readonly scopeKey: string }) | null
  >(null);
  const stageRequest = stage?.scopeKey === scopeKey ? stage : null;
  const [progress, setProgress] = useState<
    (CaptureProgress & { readonly scopeKey: string }) | null
  >(null);
  const [runState, setRunState] = useState<{
    readonly scopeKey: string;
    readonly phase: RunPhase;
  } | null>(null);
  const [failures, setFailures] = useState<ReadonlySet<string> | null>(null);
  const [cachedPages, setCachedPages] = useState<{
    readonly instance: symbol;
    readonly keys: ReadonlySet<string>;
  } | null>(null);
  const stageIdRef = useRef(0);
  const pendingStageRef = useRef<ReviewStageRequest | null>(null);
  const activeScope = useRef(scope);
  const runTokenRef = useRef<object | null>(null);

  // A new scope (or unmount) abandons the old scope's stage and detaches its run.
  useEffect(() => {
    activeScope.current = scope;
    return () => {
      activeScope.current = null;
      const pending = pendingStageRef.current;
      runTokenRef.current = null;
      pending?.reject(createAbortError());
    };
  }, [scope]);

  const mountStage = useCallback(
    (
      target: CaptureScope,
      stagedDocument: RoomReviewDocument,
      groups: readonly (readonly number[])[],
    ) =>
      new Promise<ReadonlyMap<string, ReviewStagePageHandle>>((resolve, reject) => {
        if (activeScope.current !== target) {
          reject(createAbortError());
          return;
        }
        stageIdRef.current += 1;
        const request: ReviewStageRequest = {
          id: stageIdRef.current,
          document: stagedDocument,
          shareTitle: target.shareTitle,
          groups,
          resolve: (handles) => {
            if (pendingStageRef.current !== request) return;
            pendingStageRef.current = null;
            resolve(handles);
          },
          reject: (error) => {
            if (pendingStageRef.current !== request) return;
            pendingStageRef.current = null;
            reject(error);
          },
        };
        pendingStageRef.current = request;
        setStageRequest({ ...request, scopeKey: target.key });
      }),
    [],
  );

  const runCaptureJob = useCallback(
    async (
      target: CaptureScope,
      capturedDocument: RoomReviewDocument,
      pageIndexes: readonly number[],
    ) => {
      try {
        const oversized = new Set<string>();
        const isSegmented = isMiniProgram();
        for (;;) {
          const sheets = await layoutReviewSheets(
            capturedDocument,
            pageIndexes,
            (printed, groups) => mountStage(target, printed, groups),
            oversized,
          );
          const before = oversized.size;
          const units = (handle: ReviewStagePageHandle) =>
            isSegmented
              ? planCaptureBands(handle.height, SEGMENTED_CAPTURE_BAND_HEIGHT_PX).length
              : 1;
          let total = sheets.reduce((sum, sheet) => sum + units(sheet), 0);
          let done = 0;
          const report = (value: number) =>
            setProgress({ scopeKey: target.key, done: value, total });
          report(0);
          const selections = new Map<string, { indexes: readonly number[]; images: string[] }>();
          const append = (indexes: readonly number[], png: string) => {
            const key = selectionKey(indexes);
            const selection = selections.get(key) ?? { indexes, images: [] };
            selection.images.push(png);
            selections.set(key, selection);
          };
          const render = async (handle: ReviewStagePageHandle) => {
            if (activeScope.current !== target) throw createAbortError();
            let count = units(handle);
            const progress = (bandsDone: number, bands: number) => {
              total += bands - count;
              count = bands;
              report(done + bandsDone);
            };
            let png = isSegmented
              ? await captureElementSegmentedPngBase64(handle.element, progress)
              : await captureElementPngBase64(handle.element);
            done += count;
            // Try native CSS resolution before separating an otherwise complete work.
            if (isSegmented && png.length > REVIEW_UPLOAD_MAX_BASE64 && devicePixelRatio > 1) {
              total += count;
              png = await captureElementSegmentedPngBase64(handle.element, progress, 1);
              done += count;
            }
            report(done);
            return isSegmented && png.length > REVIEW_UPLOAD_MAX_BASE64 ? null : png;
          };
          for (const sheet of sheets) {
            const combined = sheet.items.length > 1 ? await render(sheet) : null;
            if (combined !== null) {
              append(pageIndexes, combined);
              continue;
            }
            if (sheet.items.length > 1)
              total += sheet.items.reduce((sum, item) => sum + units(item), 0);
            for (const item of sheet.items) {
              const png = await render(item);
              if (png === null) {
                oversized.add(item.key);
                continue;
              }
              append(pageIndexes, png);
              // A continuation may share another sheet with neighbours. Never cache a partial work.
              if (item.key !== pageAt(capturedDocument, item.source).key) continue;
              const work = workIndexes(capturedDocument, item.source);
              if (work.length < pageIndexes.length) append(work, png);
            }
          }
          if (oversized.size !== before) continue;
          for (const [key, selection] of selections) {
            target.pages.set(
              key,
              shareFiles(capturedDocument, selection.indexes, selection.images),
            );
          }
          if (activeScope.current === target)
            setCachedPages({ instance: target.instance, keys: new Set(target.pages.keys()) });
          return;
        }
      } finally {
        setStageRequest((current) => (current?.scopeKey === target.key ? null : current));
        if (activeScope.current === target) setProgress(null);
      }
    },
    [mountStage],
  );

  const capture = useCallback(
    async (
      target: CaptureScope,
      capturedDocument: RoomReviewDocument,
      pageIndexes: readonly number[],
    ) => {
      for (;;) {
        if (target.pages.has(selectionKey(pageIndexes))) return;
        if (target.job === null) {
          const job: Promise<void> = runCaptureJob(target, capturedDocument, pageIndexes).finally(
            () => {
              if (target.job === job) target.job = null;
            },
          );
          target.job = job;
        }
        await target.job;
      }
    },
    [runCaptureJob],
  );

  const requireScope = useCallback((): {
    readonly target: CaptureScope;
    readonly sharedDocument: RoomReviewDocument;
  } => {
    if (scope === null || document === null) {
      throw new Error('[FAIL-FAST] Review export used without a document this viewer may share');
    }
    return { target: scope, sharedDocument: document };
  }, [document, scope]);

  const isCached = useCallback(
    (target: CaptureScope, pageIndexes: readonly number[]) =>
      target.pages.has(selectionKey(pageIndexes)),
    [],
  );

  const readiness = useCallback(
    (pageIndexes: readonly number[]): RoomReviewExportReadiness => {
      const { target } = requireScope();
      const keys = cachedPages?.instance === target.instance ? cachedPages.keys : null;
      const key = selectionKey(pageIndexes);
      if (keys?.has(key)) {
        const images = target.pages.get(key);
        if (!images) throw new Error('[FAIL-FAST] Ready review selection has no images');
        return { kind: 'ready', images };
      }
      if (stageRequest === null) {
        return failures?.has(key) && target.failedSelections.has(key)
          ? { kind: 'failed' }
          : { kind: 'idle' };
      }
      return {
        kind: 'capturing',
        progress:
          progress !== null && progress.scopeKey === target.key
            ? { done: progress.done, total: progress.total }
            : null,
      };
    },
    [cachedPages, failures, progress, requireScope, stageRequest],
  );

  const prepare = useCallback(
    (pageIndexes: readonly number[], retry = false) => {
      const { target, sharedDocument } = requireScope();
      const key = selectionKey(pageIndexes);
      if (target.job !== null || (!retry && target.failedSelections.has(key))) return;
      if (isCached(target, pageIndexes)) return;
      if (retry) target.failedSelections.delete(key);
      capture(target, sharedDocument, pageIndexes).catch((error: unknown) => {
        // A failed drawing shows its own retry; a closed scope has no reader left.
        if (error instanceof ReviewImageFailedError || isAbortError(error)) return;
        if (activeScope.current !== target) return;
        target.failedSelections.add(key);
        setFailures(new Set(target.failedSelections));
        if (retry) reportCaptureFailure(error);
        else
          handleError(error, { label: '预生成战报截图', logger: roomScreenLog, feedback: false });
      });
    },
    [capture, isCached, requireScope],
  );

  const share = useCallback(
    async (pageIndexes: readonly number[]) => {
      const { target, sharedDocument } = requireScope();
      if (runTokenRef.current !== null) {
        throw new Error('[FAIL-FAST] A review share is already running');
      }
      const token = {};
      runTokenRef.current = token;
      const isCurrent = () => runTokenRef.current === token;
      const enter = (phase: RunPhase) => {
        if (isCurrent()) setRunState({ scopeKey: target.key, phase });
      };
      try {
        if (!isCached(target, pageIndexes)) {
          enter('preparing');
          try {
            await capture(target, sharedDocument, pageIndexes);
          } catch (error) {
            if (isCurrent()) reportCaptureFailure(error);
            return;
          }
          if (!isCurrent()) return;
        }
        const images = target.pages.get(selectionKey(pageIndexes));
        if (!images) throw new Error('[FAIL-FAST] Review selection was not captured');
        const inMiniProgram = isMiniProgram();
        try {
          if (inMiniProgram) {
            enter('uploading');
            const urls = await uploadShareImages(images);
            if (!isCurrent()) return;
            await previewUploadedImages(urls);
            return;
          }
          enter('handingOff');
          const outcome = await shareImagesBase64(images, target.shareTitle);
          if (outcome === 'downloaded' && isCurrent()) toast.success('已发起下载');
        } catch (error) {
          if (!isCurrent()) return;
          handleError(error, {
            label: '分享',
            logger: roomScreenLog,
            alertMessage: inMiniProgram ? '无法上传图片，请稍后重试' : '无法分享图片，请稍后重试',
            expectedCodes: [401],
          });
        }
      } finally {
        if (isCurrent()) {
          runTokenRef.current = null;
          setRunState(null);
        }
      }
    },
    [capture, isCached, requireScope],
  );

  const cancel = useCallback(() => {
    runTokenRef.current = null;
    setRunState(null);
  }, []);

  const activeRun = runState !== null && runState.scopeKey === scopeKey ? runState : null;
  let run: RoomReviewShareRun | null = null;
  if (activeRun?.phase === 'uploading') {
    run = { phase: 'uploading' };
  } else if (activeRun?.phase === 'preparing') {
    run =
      progress !== null && progress.scopeKey === scopeKey
        ? { phase: 'capturing', done: progress.done, total: progress.total }
        : { phase: 'preparing' };
  }

  return {
    stageRequest,
    pageWidth,
    run,
    isSharing: activeRun !== null,
    readiness,
    prepare,
    share,
    cancel,
  };
}
