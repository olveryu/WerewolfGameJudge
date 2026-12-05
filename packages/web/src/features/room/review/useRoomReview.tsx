/**
 * useRoomReview — the one review integration every game room uses.
 *
 * Resolves the game's contribution for this viewer (validating the
 * document), and returns the entry every surface renders through the
 * shared builders (carrying the game's confirmation as a declared question), `open` (the
 * dialog at a page), `shareAll` (a dialog-less export for host closing
 * flows), and the overlay — dialog, hidden export stage and share
 * progress — for the room's game overlays. While the dialog is open and
 * the viewer may share, the pages are captured in the background so a
 * tap hands them to the share sheet at once.
 */

import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';

import { type KeyGroup, useKeyGroup } from '@/components/useKeyGroup';
import type { DispatchOutcome } from '@/platform/realtime/types';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

import { viewConfirmation } from '../model/RoomAction';
import type { RoomViewer } from '../model/RoomViewer';
import { assertReviewDocument } from './assertReviewDocument';
import { RoomReviewDialog, type RoomReviewShareControls } from './components/RoomReviewDialog';
import { RoomReviewExportStage } from './components/RoomReviewExportStage';
import {
  formatReviewShareRun,
  RoomReviewProgressModal,
} from './components/RoomReviewProgressModal';
import {
  reportReviewAcknowledgement,
  REVIEW_ACKNOWLEDGEMENT_LABEL,
} from './reportReviewAcknowledgement';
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

export interface UseRoomReviewInput<TState, TCommand extends ReviewCompleteCommand> {
  readonly contribution: RoomReviewContribution<TState>;
  readonly state: TState;
  readonly viewer: RoomViewer;
  readonly roomId: string;
  readonly roomCode: string;
  /** Fired when the dialog opens, after the game's confirmation; null when the game tracks nothing. */
  readonly onOpened: (() => void) | null;
  /**
   * The viewer's pending acknowledgement, captured when the dialog opens and sent only when that
   * dialog is explicitly closed; null when there is nothing to acknowledge.
   */
  readonly completion?: RoomReviewCompletion<TCommand> | null;
  readonly isPending?: boolean;
}

/**
 * The review-complete command and the session's durable acknowledgement channel
 * (`ReadyRoomSession.acknowledge`): closing the dialog never contends with a gesture in flight.
 */
export interface RoomReviewCompletion<TCommand extends ReviewCompleteCommand> {
  readonly command: TCommand;
  readonly acknowledge: (
    label: string,
    command: TCommand,
  ) => Promise<DispatchOutcome<BaseGameState<string>>>;
}

interface ReviewCompleteCommand {
  readonly type: string;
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

/**
 * Sends the acknowledgement a closed review owes. Closing is not a key that waits: the dialog is
 * already gone, and the durable channel delivers the intent in the background, so nothing on the
 * page shows it in flight. Same intent, same promise (CommandOutbox); the engine answers a repeat
 * with alreadyCompleted, so a second close needs no guard here.
 */
function sendReviewAcknowledgement<TCommand extends ReviewCompleteCommand>(
  { command, acknowledge }: RoomReviewCompletion<TCommand>,
  roomCode: string,
  roundKey: string,
): void {
  void acknowledge(REVIEW_ACKNOWLEDGEMENT_LABEL, command)
    .then((outcome) => {
      reportReviewAcknowledgement(outcome, { roomCode, roundKey, commandType: command.type });
    })
    .catch((error: unknown) => {
      handleError(error, {
        label: REVIEW_ACKNOWLEDGEMENT_LABEL,
        logger: roomScreenLog,
        feedback: false,
      });
    });
}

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

type ReviewShareKey = 'all' | 'page';

function resolveShareControls(input: {
  readonly pageIndex: number;
  readonly allPages: readonly number[];
  readonly sharing: RoomReviewSharing;
  readonly failedImagePage: number | null;
  readonly readiness: RoomReviewExportReadiness | null;
  readonly exporter: RoomReviewExport;
  readonly keys: KeyGroup<ReviewShareKey>;
  readonly pageCount: number;
}): RoomReviewShareControls {
  const { pageIndex, allPages, sharing, failedImagePage, readiness, exporter, keys } = input;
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
    shareAllKey: keys.key('all', '保存／分享全部', () => exporter.share(allPages)),
    sharePageKey:
      allPages.length > 1
        ? keys.key('page', '仅分享本页', () => exporter.share([pageIndex]))
        : null,
    preparing,
    status:
      exporter.run !== null
        ? formatReviewShareRun(exporter.run)
        : exporter.isSharing
          ? '正在打开分享…'
          : null,
    onCancel: exporter.run !== null ? exporter.cancel : null,
  };
}

export function useRoomReview<
  TState,
  TCommand extends ReviewCompleteCommand = ReviewCompleteCommand,
>(input: UseRoomReviewInput<TState, TCommand>): RoomReviewController {
  const { contribution, state, viewer, roomId, roomCode, onOpened, completion, isPending } = input;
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
  const roundKey = document?.roundKey ?? null;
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
    readonly completion: RoomReviewCompletion<TCommand> | null;
  } | null>(null);
  if (openState !== null && openState.roundKey !== roundKey) setOpenState(null);
  const openPageIndex =
    document !== null && openState !== null && openState.roundKey === document.roundKey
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
      setOpenState({
        roundKey: openedDocument.roundKey,
        pageKey: targetKey,
        completion: completion ?? null,
      });
      if (onOpened !== null) onOpened();
    },
    [availability, onOpened, completion],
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
  const shareKeys = useKeyGroup<ReviewShareKey>('复盘分享', {
    heldBy: exporter.isSharing || readiness?.kind === 'idle' || readiness?.kind === 'capturing',
  });
  const shareControls =
    openPageIndex === null || document === null || availability.kind !== 'available'
      ? null
      : resolveShareControls({
          pageIndex: openPageIndex,
          allPages,
          sharing: availability.sharing,
          failedImagePage,
          readiness,
          exporter,
          keys: shareKeys,
          pageCount: document.pages.length,
        });
  const readinessKind = readiness?.kind ?? null;
  const { prepare } = exporter;
  useEffect(() => {
    if (readinessKind === 'idle') prepare(allPages);
  }, [allPages, prepare, readinessKind]);

  const entry: RoomReviewEntry | null =
    availability.kind === 'notEnded'
      ? null
      : availability.kind === 'notPermitted'
        ? {
            isEnabled: false,
            disabledReason: availability.reason,
            ...(isPending ? { isPending } : {}),
          }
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
            ...(isPending ? { isPending } : {}),
          };

  const overlay = (
    <ReviewAssetStoreContext.Provider value={assetStore}>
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
        onClose={() => {
          setOpenState(null);
          if (openState === null || openState.completion === null) return;
          sendReviewAcknowledgement(openState.completion, roomCode, openState.roundKey);
        }}
      />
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
