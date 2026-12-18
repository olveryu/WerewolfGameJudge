import './GamePickerPage.css';

import { useNavigate, useParams, useSearchParams } from 'react-router';

import { ScreenHeader } from '@/components/ScreenHeader';
import { gamePickerPath } from '@/features/navigation/model/gamePaths';
import {
  GAME_PICKER_TIER_TITLE,
  gameBoxImage,
  gamePickerShelves,
  gamePickerTargetPath,
  parseGamePickerPurpose,
  parseGamePickerTier,
} from '@/features/navigation/model/gamePicker';
import { useWarmGamePickerGuides } from '@/features/navigation/useWarmGamePicker';
import { TESTIDS } from '@/testids';

import { GameBox } from './GameBox';
import { GameCabinet, GameShelf } from './GameCabinet';

/**
 * One tier's shelf of the game picker (`/games/:tier?purpose=`): every game of the tier as a box
 * in the cabinet (gamePickerShelves). A box opens its game's new room configuration or its guide;
 * Back returns to the entry page.
 */
export function GameTierPage() {
  const navigate = useNavigate();
  const params = useParams();
  const [searchParams] = useSearchParams();
  const tier = parseGamePickerTier(params.tier);
  const purpose = parseGamePickerPurpose(searchParams.get('purpose'));
  const shelves = gamePickerShelves(purpose, tier);
  useWarmGamePickerGuides(purpose, tier);

  return (
    <main className="picker" data-testid={TESTIDS.gamePickerTierPage(tier)}>
      <ScreenHeader title={GAME_PICKER_TIER_TITLE[tier]} parentPath={gamePickerPath(purpose)} />
      <div className="picker-body">
        <GameCabinet>
          {shelves.map((shelf, shelfIndex) => (
            <GameShelf
              key={shelf.size}
              columns={shelf.columns}
              items={shelf.options}
              itemKey={(option) => option.gameType}
            >
              {(option, optionIndex) => (
                <GameBox
                  size={shelf.size}
                  name={option.displayName}
                  image={gameBoxImage(option.boxArt, shelf.size)}
                  priority={shelfIndex === 0 && optionIndex === 0}
                  testId={TESTIDS.gameModePickerOption(option.gameType)}
                  onSelect={() => void navigate(gamePickerTargetPath(purpose, option.gameType))}
                />
              )}
            </GameShelf>
          ))}
        </GameCabinet>
      </div>
    </main>
  );
}
