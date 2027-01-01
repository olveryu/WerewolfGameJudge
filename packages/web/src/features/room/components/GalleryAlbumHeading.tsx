/**
 * Gallery album heading: which album or story it is, whose relay, and the gallery countdown.
 *
 * Game-agnostic, so every relay gallery shares this one heading.
 */

import './GalleryAlbumHeading.css';

import { PlacedHeading } from '@/components/SectionHeading';
import type { RelayWork } from '@/features/room/model/galleryRelay';
import type { RoomStageTimerModel } from '@/features/room/model/RoomStage';
import { TESTIDS } from '@/testids';

import { RoomBanner, RoomWorkspaceBanner, type RoomWorkspaceConfiguration } from './RoomBanner';
import { StageTimerChip } from './StageTimerChip';

/** Renders the gallery's heading copy beside its countdown pill. */
export function GalleryAlbumHeading({
  eyebrow,
  title,
  ...context
}: Pick<RelayWork, 'eyebrow' | 'title'> &
  (
    | {
        readonly configuration: RoomWorkspaceConfiguration;
        readonly timer: RoomStageTimerModel | null;
      }
    | Pick<RelayWork, 'gameType'>
  )) {
  const timer = 'timer' in context ? context.timer : null;
  const copy = (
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
  );
  return 'configuration' in context ? (
    <RoomWorkspaceBanner {...context.configuration}>{copy}</RoomWorkspaceBanner>
  ) : (
    <div className="room-workspace-banner">
      <RoomBanner gameType={context.gameType}>{copy}</RoomBanner>
    </div>
  );
}
