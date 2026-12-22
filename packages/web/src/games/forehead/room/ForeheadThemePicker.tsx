/**
 * The host's last step before a deal: which packs are on the table. Ticking is local; the confirm
 * key starts the game with exactly the ticked packs, and the room keeps them as its choice.
 */

import {
  FOREHEAD_THEMES,
  type ForeheadConfig,
  type ForeheadTheme,
} from '@game-judge/game-engine/games/forehead/public';
import { useState } from 'react';

import { DraftFieldset } from '@/components/DraftFieldset';
import { OptionTiles } from '@/components/OptionTiles';
import { PickerSheet } from '@/components/PickerSheet';
import { useOverlayContent } from '@/components/useOverlayContent';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { HOST_ACTION_KEYS } from '@/features/room/model/hostManagementActions';
import { FOREHEAD_THEME_PICTURES } from '@/games/forehead/components/foreheadThemePictures';
import { countForeheadThemes, presentForeheadTheme } from '@/games/forehead/model/themes';
import { TESTIDS } from '@/testids';

import { getForeheadSeatShortage } from './foreheadRoomAdapter';
import type { ForeheadRoomScreenState } from './hooks/useForeheadRoomState';

const THEME_TILES = FOREHEAD_THEMES.map((theme) => {
  const { label, cardCount } = presentForeheadTheme(theme);
  return {
    value: theme,
    label,
    hint: `${cardCount} 张`,
    picture: FOREHEAD_THEME_PICTURES[theme],
  };
});

/** Mounts the picker for one opening, so every opening starts from the room's own choice. */
export function ForeheadThemePicker({ screen }: { readonly screen: ForeheadRoomScreenState }) {
  const { content, open, onExitComplete } = useOverlayContent(
    screen.isPickingThemes ? screen.state.config : null,
  );
  if (content === null) return null;
  return (
    <ThemePickerSheet
      screen={screen}
      config={content}
      open={open}
      onExitComplete={onExitComplete}
    />
  );
}

function ThemePickerSheet({
  screen,
  config,
  open,
  onExitComplete,
}: {
  readonly screen: ForeheadRoomScreenState;
  readonly config: ForeheadConfig;
  readonly open: boolean;
  readonly onExitComplete: () => void;
}) {
  const { state, submit, closeThemePicker } = screen;
  const [themes, setThemes] = useState<readonly ForeheadTheme[]>(config.themes);
  // The connection may drop or someone may stand up while the host is choosing.
  const blockedReason =
    screen.shellModel.connection.status.kind === 'live'
      ? (getForeheadSeatShortage(state) ?? (themes.length === 0 ? '至少选择一个词库' : null))
      : '连接断开，恢复后才能开始';
  return (
    <PickerSheet
      open={open}
      title="选词库"
      header={{ description: '勾一个或几个，选几个就把牌混在一起发', closeLabel: null }}
      onClose={closeThemePicker}
      onExitComplete={onExitComplete}
      // Leaving while the start is on its way would drop its outcome.
      heldBy="any"
      testId={TESTIDS.foreheadThemePicker}
      confirm={{
        label: '开始游戏',
        disabled: blockedReason !== null,
        press: {
          submit: commandSubmitKey(HOST_ACTION_KEYS.startGame, '开始游戏', (actionKey) =>
            submit(
              '开始游戏',
              {
                type: 'forehead.game.begin',
                gameSequence: state.gameSequence,
                expectedPhase: 'lobby',
                themes,
              },
              { actionKey },
            ),
          ),
        },
        secondary: {
          label: '取消',
          onClick: closeThemePicker,
          testId: TESTIDS.foreheadThemeCancel,
        },
        note: blockedReason ?? `已选 ${countForeheadThemes(themes)}`,
        testId: TESTIDS.foreheadThemeConfirm,
      }}
    >
      <DraftFieldset legend="选词库">
        <OptionTiles
          label="词库"
          options={THEME_TILES}
          value={themes}
          onChange={setThemes}
          tileTestId={TESTIDS.foreheadThemeOption}
        />
      </DraftFieldset>
    </PickerSheet>
  );
}
