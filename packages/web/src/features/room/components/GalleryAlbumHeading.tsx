/**
 * Gallery album heading: which album or story it is, whose relay, and the gallery countdown.
 *
 * Game-agnostic, so every relay gallery shares this one heading.
 */

import './GalleryAlbumHeading.css';

import { PlacedHeading } from '@/components/SectionHeading';
import type { RoomStageTimerModel } from '@/features/room/model/RoomStage';
import { TESTIDS } from '@/testids';

import { RoomWorkspaceBanner, type RoomWorkspaceConfiguration } from './RoomBanner';
import { StageTimerChip } from './StageTimerChip';

/** Renders the gallery's heading copy beside its countdown pill. */
export function GalleryAlbumHeading({
  configuration,
  eyebrow,
  title,
  timer,
}: {
  readonly configuration: RoomWorkspaceConfiguration;
  /** Which album or story of the round (第 x / N 本画册 · 第 x / N 篇). */
  readonly eyebrow: string;
  /** Whose relay it is (米粒的接龙 · 可可开头的故事). */
  readonly title: string;
  /** Null when this screen has no countdown (the ended review); StageTimerChip reads 不限时. */
  readonly timer: RoomStageTimerModel | null;
}) {
  return (
    <RoomWorkspaceBanner {...configuration}>
      <div className="gallery-album-heading room-banner-copy">
        <div className="gallery-album-heading-copy">
          <p className="gallery-album-heading-eyebrow" data-testid={TESTIDS.galleryAlbumEyebrow}>
            {eyebrow}
          </p>
          <PlacedHeading
            className="gallery-album-heading-title"
            data-testid={TESTIDS.galleryAlbumTitle}
          >
            {title}
          </PlacedHeading>
        </div>
        {timer !== null && (
          <div className="gallery-album-timer">
            <StageTimerChip timer={timer} look="gallery" />
          </div>
        )}
      </div>
    </RoomWorkspaceBanner>
  );
}
