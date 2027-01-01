/**
 * useRoomReview — the one review integration every game room uses.
 *
 * Resolves the game's contribution for this viewer (validating the
 * document), and returns the entry every surface renders through the
 * shared builders (carrying the game's confirmation as a declared question), `open` (the
 * dialog at a page), `shareAll` (a dialog-less export with no current
 * caller), and the overlay — dialog, hidden export stage and share
 * progress — for the room's game overlays. While the dialog is open and
 * the viewer may share, the pages are captured in the background so a
 * tap hands them to the share sheet at once.
 */

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';

import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';

import { viewConfirmation } from '../model/RoomAction';
import type { RoomViewer } from '../model/RoomViewer';
import type { ShareImage } from '../services/shareImage';
import { assertReviewDocument } from './assertReviewDocument';
import { RoomReviewDialog, type RoomReviewShareControls } from './components/RoomReviewDialog';
import { RoomReviewExportStage } from './components/RoomReviewExportStage';
import {
  formatReviewShareRun,
  RoomReviewProgressModal,
} from './components/RoomReviewProgressModal';
import {
  createReviewAssetStore,
  type ReviewAssetStore,
  ReviewAssetStoreContext,
} from './reviewAssetStore';
import { formatReviewShareTitle } from './reviewCopy';
import type { RoomReviewEntry } from './roomReviewActions';
import type { RoomReviewContribution, RoomReviewDocument, RoomReviewSharing } from './types';
import {
  type RoomReviewExport,
  type RoomReviewExportReadiness,
  useRoomReviewExport,
} from './useRoomReviewExport';

export interface UseRoomReviewInput<TState> {
  readonly contribution: RoomReviewContribution<TState>;
  readonly state: TState;
  readonly viewer: RoomViewer;
  readonly roomId: string;
  readonly roomCode: string;
}

export interface RoomReviewController {
  /** The entry for this viewer; null while there is nothing to review. */
  readonly entry: RoomReviewEntry | null;
  /** Opens the dialog at a page (the first when null). The entry declares the game's question; the surface showing it asks first. */
  readonly open: (pageKey: string | null) => void;
  /** Exports every page to the platform without the dialog; requires a document this viewer may share. */
  readonly shareAll: () => Promise<void>;
  /** Dialog, export stage and share progress, for the room's game overlays. */
  readonly overlay: ReactNode;
}

/** Read-only mirror of the open viewer's whole-round export, never a share trigger. */
export const ReviewOutputContext = createContext<
  ((output: string | readonly ShareImage[]) => void) | null
>(null);

function pageIndexOf(document: RoomReviewDocument, pageKey: string): number {
  const index = document.pages.findIndex((page) => page.key === pageKey);
  if (index < 0) {
    throw new Error(`[FAIL-FAST] Review ${document.fileStem} has no page ${pageKey}`);
  }
  return index;
}

/** The first page holding a drawing whose load or decode failed; null when none failed. */
function findFailedImagePage(
  document: RoomReviewDocument,
  read: ReviewAssetStore['read'],
): number | null {
  const index = document.pages.findIndex((page) =>
    page.blocks.some((block) => block.kind === 'image' && read(block.assetId)?.status === 'failed'),
  );
  return index < 0 ? null : index;
}

function resolveShareControls(input: {
  readonly selectedPages: readonly number[];
  readonly allPages: readonly number[];
  readonly sharing: RoomReviewSharing;
  readonly failedImagePage: number | null;
  readonly readiness: RoomReviewExportReadiness | null;
  readonly selectedReadiness: RoomReviewExportReadiness | null;
  readonly exporter: RoomReviewExport;
  readonly pageCount: number;
}): RoomReviewShareControls {
  const { selectedPages, allPages, sharing, failedImagePage, readiness, exporter } = input;
  const selected = input.selectedReadiness;
  if (!sharing.isAllowed) return { kind: 'denied', reason: sharing.reason };
  if (!exporter.isSharing && failedImagePage !== null) {
    return {
      kind: 'blocked',
      reason:
        input.pageCount === 1
          ? '有图片加载失败，点击图片重试后再分享'
          : `第 ${failedImagePage + 1} 页有图片加载失败，点击图片重试后再分享`,
    };
  }
  const preparing =
    exporter.isSharing || readiness === null
      ? null
      : readiness.kind === 'idle'
        ? '正在准备…'
        : readiness.kind === 'capturing'
          ? readiness.progress === null
            ? '正在准备…'
            : `正在生成 ${readiness.progress.done}/${readiness.progress.total}`
          : null;
  return {
    kind: 'available',
    // exporter.share presents its own failures and never rejects (a rejection is a bug, logged
    // by the group).
    shareAllKey: {
      key: 'all',
      label: '保存／分享全部',
      action: async () => {
        if (readiness?.kind === 'failed') exporter.prepare(allPages, true);
        else await exporter.share(allPages);
      },
    },
    pagePreparing: selected?.kind === 'idle' || selected?.kind === 'capturing',
    retryPage: selected?.kind === 'failed',
    sharePageKey:
      allPages.length > selectedPages.length
        ? {
            key: 'page',
            label: '分享当前作品',
            action: async () => {
              if (selected?.kind === 'failed') exporter.prepare(selectedPages, true);
              else await exporter.share(selectedPages);
            },
          }
        : null,
    preparing: readiness?.kind === 'failed' ? '重新生成整局' : preparing,
    status:
      exporter.run !== null
        ? formatReviewShareRun(exporter.run)
        : exporter.isSharing
          ? '正在打开分享…'
          : null,
    onCancel: exporter.run !== null ? exporter.cancel : null,
  };
}

export function useRoomReview<TState>(input: UseRoomReviewInput<TState>): RoomReviewController {
  const { contribution, state, viewer, roomId, roomCode } = input;
  const { userId, isHost, seat } = viewer;
  const availability = useMemo(() => {
    const resolved = contribution.resolve({ state, viewer: { userId, isHost, seat }, roomCode });
    if (resolved.kind === 'available') assertReviewDocument(resolved.document);
    return resolved;
  }, [contribution, isHost, roomCode, seat, state, userId]);
  const document = availability.kind === 'available' ? availability.document : null;
  const sharedDocument =
    availability.kind === 'available' && availability.sharing.isAllowed ? document : null;
  const allPages = useMemo(
    () => (document === null ? [] : document.pages.map((_, index) => index)),
    [document],
  );

  // One asset scope per reviewed round: a new round starts with no drawings loaded.
  const roundKey =
    document === null ? null : JSON.stringify([roomId, userId, seat, document.roundKey]);
  const [assetScope, setAssetScope] = useState(() => ({
    roundKey,
    store: createReviewAssetStore(),
  }));
  if (assetScope.roundKey !== roundKey) {
    setAssetScope({ roundKey, store: createReviewAssetStore() });
  }
  const assetStore = assetScope.store;
  useEffect(() => () => assetStore.abortPending(), [assetStore]);
  const failedImagePage = useSyncExternalStore(assetStore.subscribe, () =>
    document === null ? null : findFailedImagePage(document, assetStore.read),
  );

  const [openState, setOpenState] = useState<{
    readonly roundKey: string;
    readonly pageKey: string;
  } | null>(null);
  if (openState !== null && openState.roundKey !== roundKey) setOpenState(null);
  const openPageIndex =
    document !== null && openState !== null && openState.roundKey === roundKey
      ? pageIndexOf(document, openState.pageKey)
      : null;

  const exporter = useRoomReviewExport({
    roomId,
    userId,
    shareTitle: formatReviewShareTitle(roomCode),
    document: sharedDocument,
  });

  const open = useCallback(
    (pageKey: string | null) => {
      if (availability.kind !== 'available') {
        throw new Error(`[FAIL-FAST] Review opened while ${availability.kind}`);
      }
      const { document: openedDocument } = availability;
      const [firstPage] = openedDocument.pages;
      if (firstPage === undefined) throw new Error('[FAIL-FAST] Review document has no pages');
      const targetKey = pageKey ?? firstPage.key;
      pageIndexOf(openedDocument, targetKey);
      if (roundKey === null) throw new Error('Review opened without a room scope');
      setOpenState({ roundKey, pageKey: targetKey });
    },
    [availability, roundKey],
  );

  const shareAll = useCallback(() => {
    if (sharedDocument === null) {
      throw new Error('[FAIL-FAST] Review shared without a document this viewer may share');
    }
    return exporter.share(allPages);
  }, [allPages, exporter, sharedDocument]);

  const readiness =
    openPageIndex !== null && sharedDocument !== null && failedImagePage === null
      ? exporter.readiness(allPages)
      : null;
  // The share keys own their presses; a share no key started (shareAll) or a background capture
  // holds them.
  const shareKeys = useKeyGroup('复盘分享', {
    heldBy: exporter.isSharing || readiness?.kind === 'idle' || readiness?.kind === 'capturing',
  });
  const selectedPages = useMemo(() => {
    if (openPageIndex === null || !document) return [];
    const work = document.pages[openPageIndex]?.relay;
    return work
      ? allPages.filter((index) => document.pages[index]?.relay?.key === work.key)
      : [openPageIndex];
  }, [allPages, document, openPageIndex]);
  const selectedReadiness =
    readiness && selectedPages.length < allPages.length ? exporter.readiness(selectedPages) : null;
  const shareControls =
    openPageIndex === null || document === null || availability.kind !== 'available'
      ? null
      : resolveShareControls({
          selectedPages,
          selectedReadiness,
          allPages,
          sharing: availability.sharing,
          failedImagePage,
          readiness,
          exporter,
          pageCount: document.pages.length,
        });
  const readinessKind = readiness?.kind ?? null;
  const publish = useContext(ReviewOutputContext);
  const images = readiness?.kind === 'ready' ? readiness.images : null;
  useEffect(() => {
    if (!publish) return;
    if (availability.kind === 'notEnded') publish('本局尚未结束');
    else if (availability.kind === 'notPermitted') publish(availability.reason);
    else if (!availability.sharing.isAllowed) publish(availability.sharing.reason);
    else if (openPageIndex === null) publish('请在中栏打开本局复盘');
    else if (failedImagePage !== null) publish('原画加载失败，请在复盘中重试');
    else if (readinessKind === 'failed') publish('生成失败，请在复盘中重试分享');
    else publish(images ?? '正在生成整局图片…');
    return () => publish('请在中栏打开本局复盘');
  }, [availability, failedImagePage, images, openPageIndex, publish, readinessKind]);
  const { prepare } = exporter;
  const selectedKind = selectedReadiness?.kind;
  useEffect(() => {
    if (readinessKind === 'idle') prepare(allPages);
    else if (selectedKind === 'idle') prepare(selectedPages);
  }, [allPages, prepare, readinessKind, selectedKind, selectedPages]);

  const entry: RoomReviewEntry | null =
    availability.kind === 'notEnded'
      ? null
      : availability.kind === 'notPermitted'
        ? { isEnabled: false, disabledReason: availability.reason }
        : {
            isEnabled: true,
            onPress: () => open(null),
            // The game's question before a spoiling review is declared on the entry: the action
            // zone asks it in place, the menu in a dialog.
            ...(availability.confirmation === null
              ? {}
              : {
                  confirmation: viewConfirmation(
                    availability.confirmation.label,
                    availability.confirmation.body,
                  ),
                }),
          };

  const overlay = (
    <ReviewAssetStoreContext.Provider value={assetStore}>
      <KeyGroupProvider group={shareKeys}>
        <RoomReviewDialog
          view={
            document !== null && openPageIndex !== null && shareControls !== null
              ? { document, pageIndex: openPageIndex, shareControls }
              : null
          }
          onPageChange={(pageIndex) => {
            const page = document?.pages[pageIndex];
            if (page === undefined) throw new Error(`[FAIL-FAST] Review has no page ${pageIndex}`);
            setOpenState((previous) =>
              previous === null ? null : { ...previous, pageKey: page.key },
            );
          }}
          onClose={() => setOpenState(null)}
        />
      </KeyGroupProvider>
      {exporter.stageRequest !== null && (
        <RoomReviewExportStage
          key={exporter.stageRequest.id}
          request={exporter.stageRequest}
          width={exporter.pageWidth}
        />
      )}
      <RoomReviewProgressModal
        run={openPageIndex === null ? exporter.run : null}
        onCancel={exporter.cancel}
      />
    </ReviewAssetStoreContext.Provider>
  );

  return { entry, open, shareAll, overlay };
}
