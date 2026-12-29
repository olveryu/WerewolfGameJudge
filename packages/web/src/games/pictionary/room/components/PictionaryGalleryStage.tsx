/** Synchronized Pictionary gallery and the post-round local album browser. */

import {
  createPictionaryCommand,
  type PictionaryCommandInput,
  type PictionaryPublicCommand,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { Button } from '@/components/Button';
import { InkIcon } from '@/components/InkIcon';
import { GalleryAlbumHeading } from '@/features/room/components/GalleryAlbumHeading';
import { GalleryAlbumStage } from '@/features/room/components/GalleryAlbumStage';
import { GalleryPlaybackControls } from '@/features/room/components/GalleryPlaybackControls';
import { GalleryPagerControls } from '@/features/room/components/RoomControls';
import { RoomViewerNotice } from '@/features/room/components/RoomViewerNotice';
import { StageSettleRescue } from '@/features/room/components/StageSettleRescue';
import { confirmAction } from '@/features/room/confirm';
import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import { useGalleryClock } from '@/features/room/hooks/useGalleryClock';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { getPictionarySeatDisplayName } from '@/games/pictionary/model/pictionarySelectors';
import { pictionaryAlbumPageKey } from '@/games/pictionary/review/toPictionaryReviewDocument';
import {
  pictionaryGalleryImageOptions,
  pictionaryReplayOptions,
} from '@/games/pictionary/services/pictionaryReplayTransport';
import { TESTIDS } from '@/testids';

import { PICTIONARY_ACTION_KEYS } from '../pictionaryActionKeys';
import { PictionaryGalleryEntryView } from './PictionaryGalleryEntryView';
import { createPictionaryRoomSummarySettings } from './PictionaryRoomSummary';

/** Host-driven synchronized reveal of one album at a time. */
export function PictionaryGalleryStage({
  state,
  isHost,
  submit,
  remainingSeconds,
  isOverdue,
}: {
  readonly state: PictionaryState;
  readonly isHost: boolean;
  readonly submit: ReadyRoomSession<PictionaryState, PictionaryPublicCommand>['submit'];
  readonly remainingSeconds: number | null;
  readonly isOverdue: boolean;
}) {
  const clock = useGalleryClock(state.phase === 'gallery');
  const queryClient = useQueryClient();
  const activePosition =
    state.gallery === null
      ? -1
      : state.gallery.chainIndex * (state.stepIndex + 1) + state.gallery.entryIndex;
  const nextPosition = activePosition + 1;
  const nextEntry =
    state.chains[Math.floor(nextPosition / (state.stepIndex + 1))]?.entries[
      nextPosition % (state.stepIndex + 1)
    ];
  const nextDrawingId = nextEntry?.kind === 'drawing' ? nextEntry.id : null;
  const nextHasReplay = nextEntry?.kind === 'drawing' && nextEntry.media.replay !== null;
  useEffect(() => {
    if (nextDrawingId === null) return;
    void queryClient.prefetchQuery(pictionaryGalleryImageOptions(state.roomCode, nextDrawingId));
    if (nextHasReplay)
      void queryClient.prefetchQuery(pictionaryReplayOptions(state.roomCode, nextDrawingId));
  }, [nextDrawingId, nextHasReplay, queryClient, state.roomCode]);
  if (state.phase !== 'gallery' || state.gallery === null) {
    throw new Error('[FAIL-FAST] Gallery stage requires active Pictionary gallery state');
  }
  const gallery = state.gallery;
  const chain = state.chains[gallery.chainIndex];
  if (chain === undefined) throw new Error('[FAIL-FAST] Pictionary gallery chain is missing');
  if (chain.entries[gallery.entryIndex] === undefined) {
    throw new Error('[FAIL-FAST] Pictionary gallery entry is missing');
  }
  // 画廊导航是房主命令：不带接管座位、durable（跨重连重放到服务端裁决）。
  const galleryCommand = (label: string, input: PictionaryCommandInput, actionKey: string) =>
    submit(label, createPictionaryCommand(state, input, null), { durable: true, actionKey });
  const galleryKey = (key: string, label: string, input: PictionaryCommandInput) =>
    commandSubmitKey(key, label, (actionKey) => galleryCommand(label, input, actionKey));
  // 房主自救：画廊自动推进的结算逾期时，房主可重新推进。
  const rescue = (
    <StageSettleRescue
      remainingSeconds={remainingSeconds}
      isOverdue={isOverdue}
      isHost={isHost}
      retryKey={galleryKey(PICTIONARY_ACTION_KEYS.retrySettle, '重新推进', {
        type: 'pictionary.phase.retrySettle',
      })}
      waitingLabel="等待推进…"
    />
  );
  const isFirstEntry = gallery.chainIndex === 0 && gallery.entryIndex === 0;
  const isAlbumEnd = gallery.entryIndex === chain.entries.length - 1;
  const isFinalEntry = gallery.chainIndex === state.chains.length - 1 && isAlbumEnd;
  const advanceLabel = isFinalEntry ? '结束揭晓' : isAlbumEnd ? '下一本' : '下一项';
  const visibleEntries = chain.entries.slice(
    0,
    Math.min(
      chain.entries.length,
      gallery.revealedPosition - gallery.chainIndex * chain.entries.length + 1,
    ),
  );
  const controls = isHost ? (
    <>
      <GalleryPlaybackControls
        isPlaying={gallery.isPlaying}
        canTogglePlay={!isAlbumEnd && state.config.galleryItemDurationSeconds !== null}
        isFirst={isFirstEntry}
        advanceForm={isAlbumEnd ? 'primary' : 'icon'}
        advanceLabel={advanceLabel}
        rewindLabel="上一项"
        playLabel="播放"
        pauseLabel="暂停"
        finishLabel="全部揭晓"
        rewindKey={galleryKey(PICTIONARY_ACTION_KEYS.galleryRewind, '上一项', {
          type: 'pictionary.gallery.rewind',
        })}
        advanceKey={galleryKey(PICTIONARY_ACTION_KEYS.galleryAdvance, advanceLabel, {
          type: 'pictionary.gallery.advance',
        })}
        togglePlayKey={galleryKey(
          PICTIONARY_ACTION_KEYS.galleryTogglePlay,
          gallery.isPlaying ? '暂停揭晓' : '继续揭晓',
          { type: gallery.isPlaying ? 'pictionary.gallery.pause' : 'pictionary.gallery.resume' },
        )}
        finishKey={{
          ...galleryKey(PICTIONARY_ACTION_KEYS.galleryFinish, '全部揭晓', {
            type: 'pictionary.gallery.finish',
          }),
          ask: (run) =>
            confirmAction({
              label: '全部揭晓？',
              body: '立即公开全部画册并结束同步回放。',
              onConfirm: run,
            }),
        }}
        advanceTestId={TESTIDS.pictionaryGalleryAdvanceButton}
      />
      {rescue}
    </>
  ) : (
    <>
      <RoomViewerNotice testId={TESTIDS.pictionaryGalleryViewerNotice}>
        {isAlbumEnd ? '本册已揭晓，等待房主继续' : '全员正在观看同一本画册'}
      </RoomViewerNotice>
      {rescue}
    </>
  );

  return (
    <GalleryAlbumStage
      key={chain.id}
      entries={visibleEntries}
      renderEntry={(entry, index) => (
        <PictionaryGalleryEntryView
          state={state}
          entry={entry}
          entryIndex={index}
          isCurrent={index === gallery.entryIndex}
          isLast={index === visibleEntries.length - 1}
          timing={
            activePosition === gallery.revealedPosition &&
            gallery.chainIndex * chain.entries.length + index === gallery.revealedPosition
              ? gallery
              : null
          }
          clock={clock}
        />
      )}
      heading={
        <GalleryAlbumHeading
          configuration={{
            gameType: 'pictionary',
            title: '画画接龙',
            playerCount: state.config.numberOfPlayers,
            settings: createPictionaryRoomSummarySettings(state.config),
          }}
          eyebrow={`第 ${gallery.chainIndex + 1} / ${state.config.numberOfPlayers} 本画册`}
          title={`${getPictionarySeatDisplayName(state, chain.originSeat)}的接龙`}
          timer={{ label: '本条', remainingSeconds, totalSeconds: null }}
        />
      }
      follow="bottom"
      controls={controls}
      testId={TESTIDS.pictionaryStageFrame}
      listTestId={TESTIDS.pictionaryGalleryAlbum}
    />
  );
}

/** Completed round: each player pages through albums locally and can share one. */
export function PictionaryEndedStage({
  state,
  openReview,
}: {
  readonly state: PictionaryState;
  /** Opens the shared review at one album's page. */
  readonly openReview: (pageKey: string) => void;
}) {
  const [chainIndex, setChainIndex] = useState(0);
  if (state.phase !== 'ended') {
    throw new Error('[FAIL-FAST] Ended stage requires completed Pictionary state');
  }
  const chain = state.chains[chainIndex];
  if (chain === undefined) throw new Error('[FAIL-FAST] Completed Pictionary album is missing');
  const controls = (
    <div className="pictionary-ended-controls">
      <Button
        variant="secondary"
        onClick={() => openReview(pictionaryAlbumPageKey(chain))}
        data-testid={TESTIDS.pictionaryGalleryShareButton}
      >
        <InkIcon name="share" />
        分享本篇画册
      </Button>
      <GalleryPagerControls
        current={chainIndex}
        total={state.chains.length}
        prevLabel="上一本"
        nextLabel="下一本"
        onPrev={() => setChainIndex(Math.max(0, chainIndex - 1))}
        onNext={() => setChainIndex(Math.min(state.chains.length - 1, chainIndex + 1))}
        testIdScope={TESTIDS.pictionaryStageFrame}
        showPosition={false}
      />
    </div>
  );

  return (
    <GalleryAlbumStage
      key={chain.id}
      entries={chain.entries}
      renderEntry={(entry, index) => (
        <PictionaryGalleryEntryView
          state={state}
          entry={entry}
          entryIndex={index}
          isCurrent={false}
          isLast={index === chain.entries.length - 1}
        />
      )}
      heading={
        <GalleryAlbumHeading
          configuration={{
            gameType: 'pictionary',
            title: '画画接龙',
            playerCount: state.config.numberOfPlayers,
            settings: createPictionaryRoomSummarySettings(state.config),
          }}
          eyebrow={`第 ${chainIndex + 1} / ${state.chains.length} 本画册`}
          title={`${getPictionarySeatDisplayName(state, chain.originSeat)}的接龙`}
          timer={null}
        />
      }
      follow="none"
      controls={controls}
      testId={TESTIDS.pictionaryStageFrame}
      listTestId={TESTIDS.pictionaryGalleryAlbum}
    />
  );
}
