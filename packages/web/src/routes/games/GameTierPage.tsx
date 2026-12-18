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
import { GameCabinet, GameShelf, type GameShelfColumns } from './GameCabinet';

interface Shelf {
  readonly columns: GameShelfColumns;
  readonly size: GameBoxSize;
  readonly options: readonly ClientGameModeOption[];
}

/**
 * How a tier stands on its shelves: the main games' first game alone on the top shelf as the
 * widest box, the rest two to a row; the mini games three to a row (two on a narrow shelf). A
 * shelf's rows follow its width (GameCabinet.css).
 */
function tierShelves(tier: GameHomeTier, options: readonly ClientGameModeOption[]): Shelf[] {
  if (tier === 'mini') return [{ columns: 3, size: 'small', options }];
  const [first, ...rest] = options;
  if (first === undefined) throw new Error('[FAIL-FAST] The main games tier lists no game');
  return [
    { columns: 1, size: 'hero', options: [first] },
    { columns: 2, size: 'half', options: rest },
  ];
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
                  art={{
                    kind: 'cover',
                    media: { src: option.artUrl, Icon: option.Icon, fill: option.coverFill },
                  }}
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
