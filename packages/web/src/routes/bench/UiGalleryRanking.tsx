/**
 * The UI gallery's ranking page (`/__bench/ui/ranking?case=<id>`): one gallery ranking
 * (`galleryRankings.tsx`) at the room's content width, so the visual gate shoots each use and
 * state of the shared `RoomRanking` as a whole page, long tables included.
 */
import './UiGallery.css';

import { useSearchParams } from 'react-router';

import { RoomRanking } from '@/features/room/components/RoomRanking';
import { TESTIDS } from '@/testids';

import { selectGalleryRanking } from './galleryRankings';

export function UiGalleryRanking() {
  const [searchParams] = useSearchParams();
  const ranking = selectGalleryRanking(searchParams.get('case'));
  return (
    <main className="ui-gallery" data-testid={TESTIDS.uiGalleryRankingRoot}>
      <RoomRanking {...ranking} />
    </main>
  );
}
