/**
 * The packs of the next game, in the lobby card. The host ticks them right there and every tick
 * goes to the room at once, so the card always shows what 开始游戏 will deal; everyone else reads
 * the same packs without the boxes.
 */

import { FOREHEAD_THEMES, type ForeheadTheme } from '@game-judge/game-engine/games/forehead/public';
import { useState } from 'react';

import { DraftFieldset } from '@/components/DraftFieldset';
import { pressSubmitKey, useKeyGroupContext } from '@/components/keyGroup';
import { OptionTiles } from '@/components/OptionTiles';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { FOREHEAD_THEME_PICTURES } from '@/games/forehead/components/foreheadThemePictures';
import { ForeheadThemes } from '@/games/forehead/components/ForeheadThemes';
import { presentForeheadTheme } from '@/games/forehead/model/themes';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import type { ForeheadRoomScreenState } from './hooks/useForeheadRoomState';

const THEMES_KEY = 'forehead-themes';
const THEMES_LABEL = '更换词库';

const THEME_TILES = FOREHEAD_THEMES.map((theme) => {
  const { label, cardCount } = presentForeheadTheme(theme);
  return {
    value: theme,
    label,
    hint: `${cardCount} 张`,
    picture: FOREHEAD_THEME_PICTURES[theme],
  };
});

export function ForeheadLobbyThemes({ screen }: { readonly screen: ForeheadRoomScreenState }) {
  const { state, userId } = screen;
  if (state.hostUserId !== userId) return <ForeheadThemes themes={state.config.themes} />;
  return <ThemeTiles screen={screen} />;
}

function ThemeTiles({ screen }: { readonly screen: ForeheadRoomScreenState }) {
  const { state, submit } = screen;
  const commands = useKeyGroupContext('猜猜我是谁词库');
  // The ticks as pressed, until the room answers: a failed change falls back to the room's packs.
  const [sent, setSent] = useState<readonly ForeheadTheme[] | null>(null);
  const change = (themes: readonly ForeheadTheme[]) => {
    if (themes.length === 0) {
      showNoticeToast('至少选一个词库', '先勾上另一个，再取消这个');
      return;
    }
    pressSubmitKey(
      commands,
      commandSubmitKey(THEMES_KEY, THEMES_LABEL, async (actionKey) => {
        setSent(themes);
        try {
          await submit(
            THEMES_LABEL,
            {
              type: 'forehead.config.update',
              gameSequence: state.gameSequence,
              expectedPhase: 'lobby',
              config: { ...state.config, themes },
            },
            { actionKey },
          );
        } finally {
          setSent(null);
        }
      }),
    );
  };
  return (
    <div className="forehead-theme-pick">
      <p className="forehead-theme-pick-hint">勾选本局要用的词库，可以多选</p>
      {/* A field has no busy state: it freezes while any room command runs, its own included. */}
      <DraftFieldset legend="词库">
        <OptionTiles
          label="词库"
          options={THEME_TILES}
          value={sent ?? state.config.themes}
          onChange={change}
          tileTestId={TESTIDS.foreheadThemeOption}
        />
      </DraftFieldset>
    </div>
  );
}
