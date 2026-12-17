import './GamePickerPage.css';

import { useNavigate, useSearchParams } from 'react-router';

import { ScreenHeader } from '@/components/ScreenHeader';
import { gamePickerTierPath } from '@/features/navigation/model/gamePaths';
import {
  GAME_PICKER_TITLE,
  gamePickerEntries,
  parseGamePickerPurpose,
} from '@/features/navigation/model/gamePicker';
import { useWarmGamePickerTiers } from '@/features/navigation/useWarmGamePicker';
import { TESTIDS } from '@/testids';

import { GameBox } from './GameBox';
import { GameCabinet, GameShelf } from './GameCabinet';

/**
 * The game picker's entry page (`/games?purpose=`), opened from Home to create a room or to read a
 * game's guide: a cabinet filling the first screen with two boxes, the main games and the mini
 * games, each with how many games it holds. A box opens its tier's shelf.
 */
export function GamePickerPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const purpose = parseGamePickerPurpose(searchParams.get('purpose'));
  useWarmGamePickerTiers(purpose);

  return (
    <main className="picker picker-fill" data-testid={TESTIDS.gamePickerEntryPage}>
      <ScreenHeader title={GAME_PICKER_TITLE[purpose]} />
      <div className="picker-body">
        <GameCabinet fill>
          <GameShelf columns={1} items={gamePickerEntries(purpose)} itemKey={(entry) => entry.tier}>
            {(entry, index) => (
              <GameBox
                size="entry"
                name={entry.label}
                count={entry.count}
                art={{ kind: 'entry', image: entry.art, tier: entry.tier }}
                priority={index === 0}
                fill
                testId={TESTIDS.gamePickerEntryBox(entry.tier)}
                onSelect={() => void navigate(gamePickerTierPath(purpose, entry.tier))}
              />
            )}
          </GameShelf>
        </GameCabinet>
      </div>
    </main>
  );
}
