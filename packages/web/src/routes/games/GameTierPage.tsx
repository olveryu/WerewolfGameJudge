import './GamePickerPage.css';

import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';

import { ButtonLink } from '@/components/Button';
import { PickerSheet } from '@/components/PickerSheet';
import { ScreenHeader } from '@/components/ScreenHeader';
import { useOverlayContent } from '@/components/useOverlayContent';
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
import type { ClientGameModeOption } from '@/games/catalog';
import { TESTIDS } from '@/testids';

import { GameBox } from './GameBox';
import { GameCabinet, GameShelf } from './GameCabinet';

/**
 * One tier's shelf of the game picker (`/games/:tier?purpose=`): every game of the tier as a box
 * in the cabinet. Creation offers a choice on the box; guide browsing goes straight to the guide.
 */
export function GameTierPage() {
  const navigate = useNavigate();
  const params = useParams();
  const [searchParams] = useSearchParams();
  const tier = parseGamePickerTier(params.tier);
  const purpose = parseGamePickerPurpose(searchParams.get('purpose'));
  const shelves = gamePickerShelves(purpose, tier);
  const [selected, setSelected] = useState<ClientGameModeOption | null>(null);
  const choice = useOverlayContent(selected);
  const game = choice.content;
  useWarmGamePickerGuides(purpose, tier, selected?.gameType);

  function openBox(option: ClientGameModeOption) {
    if (purpose === 'create') setSelected(option);
    else void navigate(gamePickerTargetPath('guide', option.gameType));
  }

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
                  onSelect={() => openBox(option)}
                />
              )}
            </GameShelf>
          ))}
        </GameCabinet>
      </div>
      {game !== null && (
        <PickerSheet
          open={choice.open}
          title={game.displayName}
          header={{ description: null, closeLabel: '关闭' }}
          onClose={() => setSelected(null)}
          onExitComplete={choice.onExitComplete}
        >
          <div className="picker-game-actions">
            <ButtonLink
              to={gamePickerTargetPath('create', game.gameType)}
              variant="primary"
              testId={TESTIDS.gamePickerSelect}
            >
              选择
            </ButtonLink>
            <ButtonLink to={gamePickerTargetPath('guide', game.gameType)} variant="secondary">
              玩法
            </ButtonLink>
          </div>
        </PickerSheet>
      )}
    </main>
  );
}
