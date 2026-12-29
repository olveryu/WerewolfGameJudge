/** Synchronized Story Relay gallery: every player watches one story together, then browses freely. */

import type {
  StoryRelayCommand,
  StoryRelayState,
} from '@game-judge/game-engine/games/storyrelay/public';
import { useState } from 'react';

import { Button } from '@/components/Button';
import { InkIcon } from '@/components/InkIcon';
import type { SubmitKey } from '@/components/keyPress';
import { GalleryAlbumHeading } from '@/features/room/components/GalleryAlbumHeading';
import { GalleryAlbumStage } from '@/features/room/components/GalleryAlbumStage';
import { GalleryPlaybackControls } from '@/features/room/components/GalleryPlaybackControls';
import { GalleryRelayEntry } from '@/features/room/components/GalleryRelayEntry';
import { GalleryRevealText } from '@/features/room/components/GalleryRevealText';
import { GalleryPagerControls } from '@/features/room/components/RoomControls';
import { RoomViewerNotice } from '@/features/room/components/RoomViewerNotice';
import { StageSettleRescue } from '@/features/room/components/StageSettleRescue';
import { confirmAction } from '@/features/room/confirm';
import { useGalleryClock } from '@/features/room/hooks/useGalleryClock';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { TESTIDS } from '@/testids';

import { storyRelayStoryPageKey } from '../../review/toStoryRelayReviewDocument';
import { STORY_RELAY_ACTION_KEYS } from '../storyRelayActionKeys';
import {
  getStoryRelayAuthorName,
  getStoryRelayVisibleStories,
  STORY_RELAY_BLANK_ENTRY_TEXT,
} from '../storyRelayPresentation';
import { createStoryRelayRoomSummarySettings } from '../storyRelayRoomAdapter';

type StoryRelayGalleryCommandType = Extract<
  StoryRelayCommand['type'],
  | 'storyrelay.gallery.advance'
  | 'storyrelay.gallery.rewind'
  | 'storyrelay.gallery.pause'
  | 'storyrelay.gallery.resume'
  | 'storyrelay.gallery.finish'
>;

/** Keeps local rereading separate from the server's shared playback position. */
export function StoryRelayGallery({
  state,
  isHost,
  submit,
  openReview,
  remainingSeconds,
  isOverdue,
  retryKey,
}: {
  readonly state: StoryRelayState;
  readonly isHost: boolean;
  readonly submit: (
    label: string,
    command: StoryRelayCommand,
    options: { readonly actionKey: string | null },
  ) => Promise<boolean>;
  /** Opens the shared review at one story's page. */
  readonly openReview: (pageKey: string) => void;
  /** From the stage's useStageDeadline tick; null without a deadline. */
  readonly remainingSeconds: number | null;
  /** From the stage's useStageDeadline: the gallery settle is overdue. */
  readonly isOverdue: boolean;
  /** The retry key, submitting the storyrelay.phase.retrySettle command (commandSubmitKey). */
  readonly retryKey: SubmitKey;
}) {
  const [selectedStory, setSelectedStory] = useState(0);
  const isPlayback = state.phase === 'gallery';
  const clock = useGalleryClock(isPlayback);
  const playback = isPlayback ? state.gallery : null;
  if (isPlayback && playback === null) throw new Error('Story Relay gallery playback missing');
  const storyLength = state.config.numberOfPlayers;
  const chainIndex =
    playback === null ? selectedStory : Math.floor(playback.position / storyLength);
  const stories = getStoryRelayVisibleStories(state);
  const chain = stories[chainIndex];
  if (chain === undefined) throw new Error('Story Relay gallery chain missing');
  const opening = chain.entries[0];
  if (opening === undefined) {
    throw new Error('[FAIL-FAST] Story Relay gallery story has no opening');
  }
  const control = (type: StoryRelayGalleryCommandType, actionKey: string) =>
    submit('控制故事回放', { type, phaseRevision: state.phaseRevision }, { actionKey });
  const controlKey = (key: string, type: StoryRelayGalleryCommandType) =>
    commandSubmitKey(key, '控制故事回放', (actionKey) => control(type, actionKey));
  // The current story is fully revealed once the last segment is showing.
  const isStoryEnd = playback !== null && playback.position % storyLength === storyLength - 1;
  // 房主自救（D3 follow-up）：画廊自动推进的结算逾期时，房主可重新推进。
  const rescue = (
    <StageSettleRescue
      remainingSeconds={remainingSeconds}
      isOverdue={isOverdue}
      isHost={isHost}
      retryKey={retryKey}
      waitingLabel="等待推进…"
    />
  );
  let controls;
  if (playback === null) {
    controls = (
      <div className="storyrelay-ended-controls">
        <Button
          variant="secondary"
          onClick={() => openReview(storyRelayStoryPageKey(chain))}
          data-testid={TESTIDS.storyRelayGalleryShareButton}
        >
          <InkIcon name="picture" />
          分享本篇故事
        </Button>
        <GalleryPagerControls
          current={selectedStory}
          total={stories.length}
          prevLabel="上一篇故事"
          nextLabel="下一篇故事"
          onPrev={() => setSelectedStory(selectedStory - 1)}
          onNext={() => setSelectedStory(selectedStory + 1)}
          testIdScope={TESTIDS.storyRelayGallery}
          showPosition={false}
        />
      </div>
    );
  } else if (isHost) {
    controls = (
      <>
        <GalleryPlaybackControls
          isPlaying={playback.isPlaying}
          canTogglePlay={state.config.galleryItemDurationSeconds !== null}
          isFirst={playback.position === 0}
          advanceForm="icon"
          advanceLabel="下一项"
          rewindLabel="上一项"
          playLabel="播放"
          pauseLabel="暂停"
          finishLabel="全部揭晓"
          rewindKey={controlKey(STORY_RELAY_ACTION_KEYS.galleryRewind, 'storyrelay.gallery.rewind')}
          advanceKey={controlKey(
            STORY_RELAY_ACTION_KEYS.galleryAdvance,
            'storyrelay.gallery.advance',
          )}
          togglePlayKey={controlKey(
            STORY_RELAY_ACTION_KEYS.galleryTogglePlay,
            playback.isPlaying ? 'storyrelay.gallery.pause' : 'storyrelay.gallery.resume',
          )}
          finishKey={{
            ...controlKey(STORY_RELAY_ACTION_KEYS.galleryFinish, 'storyrelay.gallery.finish'),
            ask: (run) =>
              confirmAction({
                label: '全部揭晓',
                body: '立即公开剩余故事并结束回放。',
                onConfirm: run,
              }),
          }}
        />
        {rescue}
      </>
    );
  } else {
    controls = (
      <>
        <RoomViewerNotice testId={TESTIDS.storyRelayViewerNotice}>
          {isStoryEnd ? '本篇已揭晓，等待房主继续' : '全员正在观看同一篇故事'}
        </RoomViewerNotice>
        {rescue}
      </>
    );
  }
  return (
    <GalleryAlbumStage
      key={chain.id}
      entries={chain.entries}
      renderEntry={(item, index) => (
        <GalleryRelayEntry
          step={index + 1}
          stepTotal={storyLength}
          author={getStoryRelayAuthorName(state, item.authorSeat)}
          isCurrent={playback !== null && playback.position % storyLength === index}
          isLast={index === chain.entries.length - 1}
          tone="normal"
          testId={TESTIDS.storyRelayGalleryEntry}
          content={
            <p className="storyrelay-entry-text" data-testid={TESTIDS.storyRelayEntry(index)}>
              {item.kind === 'text' ? (
                <GalleryRevealText
                  text={item.text}
                  timing={
                    playback !== null &&
                    playback.position === playback.revealedPosition &&
                    chainIndex * storyLength + index === playback.revealedPosition
                      ? playback
                      : null
                  }
                  clock={clock}
                />
              ) : (
                STORY_RELAY_BLANK_ENTRY_TEXT
              )}
            </p>
          }
        />
      )}
      heading={
        <GalleryAlbumHeading
          configuration={{
            gameType: 'storyrelay',
            title: '轮流讲故事',
            playerCount: storyLength,
            settings: createStoryRelayRoomSummarySettings(state.config),
          }}
          eyebrow={`第 ${chainIndex + 1} / ${stories.length} 篇`}
          title={`${getStoryRelayAuthorName(state, opening.authorSeat)}开头的故事`}
          timer={playback === null ? null : { label: '本条', remainingSeconds, totalSeconds: null }}
        />
      }
      follow={playback === null ? 'none' : 'bottom'}
      controls={controls}
      testId={TESTIDS.storyRelayGallery}
      listTestId={TESTIDS.storyRelayGalleryList}
    />
  );
}
