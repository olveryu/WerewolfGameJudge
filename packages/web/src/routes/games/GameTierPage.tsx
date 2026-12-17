import './GamePickerPage.css';

import { useNavigate, useParams, useSearchParams } from 'react-router';

import { ScreenHeader } from '@/components/ScreenHeader';
import { gamePickerPath } from '@/features/navigation/model/gamePaths';
import {
  GAME_PICKER_TIER_TITLE,
  gamePickerOptions,
  gamePickerTargetPath,
  parseGamePickerPurpose,
  parseGamePickerTier,
} from '@/features/navigation/model/gamePicker';
import type { ClientGameModeOption } from '@/games/catalog';
import type { GameHomeTier } from '@/games/model/GameHome';
import { TESTIDS } from '@/testids';

import { GameBox, type GameBoxSize } from './GameBox';
import { GameCabinet, GameShelf } from './GameCabinet';

interface Shelf {
  readonly columns: number;
  readonly size: GameBoxSize;
  readonly options: readonly ClientGameModeOption[];
}

function shelvesOf(
  options: readonly ClientGameModeOption[],
  columns: number,
  size: GameBoxSize,
): Shelf[] {
  const shelves: Shelf[] = [];
  for (let start = 0; start < options.length; start += columns) {
    shelves.push({ columns, size, options: options.slice(start, start + columns) });
  }
  return shelves;
}

/**
 * How a tier stands on its shelves: the main games' first game alone on the top shelf as the
 * widest box, the rest two to a shelf; the mini games three to a shelf, a short last shelf filling
 * from the left.
 */
function tierShelves(tier: GameHomeTier, options: readonly ClientGameModeOption[]): Shelf[] {
  if (tier === 'mini') return shelvesOf(options, 3, 'small');
  const [first, ...rest] = options;
  if (first === undefined) throw new Error('[FAIL-FAST] The main games tier lists no game');
  return [{ columns: 1, size: 'hero', options: [first] }, ...shelvesOf(rest, 2, 'half')];
}

/**
 * One tier's shelf of the game picker (`/games/:tier?purpose=`): every game of the tier as a box
 * in the cabinet. A box opens its game's new room configuration or its guide; Back returns to the
 * entry page.
 */
export function GameTierPage() {
  const navigate = useNavigate();
  const params = useParams();
  const [searchParams] = useSearchParams();
  const tier = parseGamePickerTier(params.tier);
  const purpose = parseGamePickerPurpose(searchParams.get('purpose'));
  const shelves = tierShelves(tier, gamePickerOptions(purpose, tier));

  return (
    <main className="picker" data-testid={TESTIDS.gamePickerTierPage(tier)}>
      <ScreenHeader title={GAME_PICKER_TIER_TITLE[tier]} parentPath={gamePickerPath(purpose)} />
      <div className="picker-body">
        <GameCabinet>
          {shelves.map((shelf, shelfIndex) => (
            <GameShelf key={shelfIndex} columns={shelf.columns}>
              {shelf.options.map((option, optionIndex) => (
                <GameBox
                  key={option.gameType}
                  size={shelf.size}
                  name={option.displayName}
                  art={{
                    kind: 'cover',
                    media: { src: option.artUrl, Icon: option.Icon, fill: option.coverFill },
                  }}
                  priority={shelfIndex === 0 && optionIndex === 0}
                  testId={TESTIDS.gameModePickerOption(option.gameType)}
                  onSelect={() => void navigate(gamePickerTargetPath(purpose, option.gameType))}
                />
              ))}
            </GameShelf>
          ))}
        </GameCabinet>
      </div>
    </main>
  );
}
