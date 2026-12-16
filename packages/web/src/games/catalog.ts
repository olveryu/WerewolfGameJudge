/**
 * Exhaustive client game catalog: the only place that imports concrete games. Each entry grows as
 * the game's web screens land (home now; room, config and guide in later phases).
 */
import { GAME_REGISTRY } from '@game-judge/game-engine/games/registry';
import { GAME_TYPES, type GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { ComponentType } from 'react';

import type { RolePortraitImage } from '@/components/RolePortrait';
import type { OptionMedia } from '@/components/Select';
import { AVALON_ROLE_PORTRAIT_IMAGES } from '@/games/avalon/assets/roleAvatars';
import { createAvalonAudioPreview } from '@/games/avalon/audio/audioPreview';
import { AvalonStatsPanel } from '@/games/avalon/components/AvalonStatsPanel';
import { avalonHome } from '@/games/avalon/home';
import { DecryptoStatsPanel } from '@/games/decrypto/components/DecryptoStatsPanel';
import { decryptoHome } from '@/games/decrypto/home';
import { DrawbluffStatsPanel } from '@/games/drawbluff/components/DrawbluffStatsPanel';
import { drawbluffHome } from '@/games/drawbluff/home';
import { DrawGuessStatsPanel } from '@/games/drawguess/components/DrawGuessStatsPanel';
import { drawGuessHome } from '@/games/drawguess/home';
import { FIBKING_ROLE_PORTRAIT_IMAGES } from '@/games/fibking/assets/roleAvatars';
import { FibStatsPanel } from '@/games/fibking/components/FibStatsPanel';
import { fibHome } from '@/games/fibking/home';
import type { GameAudioPreview, GameAudioPreviewFactory } from '@/games/model/GameAudioPreview';
import type { GameHomeContribution, GameModePresentation } from '@/games/model/GameHome';
import type { GameStatsProps } from '@/games/model/GameStatsProps';
import { PictionaryStatsPanel } from '@/games/pictionary/components/PictionaryStatsPanel';
import { pictionaryHome } from '@/games/pictionary/home';
import { SECRETHITLER_ROLE_PORTRAIT_IMAGES } from '@/games/secrethitler/assets/roleAvatars';
import { SecrethitlerStatsPanel } from '@/games/secrethitler/components/SecrethitlerStatsPanel';
import { secrethitlerHome } from '@/games/secrethitler/home';
import { SpotmatchStatsPanel } from '@/games/spotmatch/components/SpotmatchStatsPanel';
import { spotmatchHome } from '@/games/spotmatch/home';
import { StoryRelayStatsPanel } from '@/games/storyrelay/components/StoryRelayStatsPanel';
import { storyRelayHome } from '@/games/storyrelay/home';
import { toolboxHome } from '@/games/toolbox/home';
import { UNDERCOVER_ROLE_PORTRAIT_IMAGES } from '@/games/undercover/assets/roleAvatars';
import { UndercoverStatsPanel } from '@/games/undercover/components/UndercoverStatsPanel';
import { undercoverHome } from '@/games/undercover/home';
import { WEREWOLF_ROLE_PORTRAIT_IMAGES } from '@/games/werewolf/assets/roleAvatars';
import { createWerewolfAudioPreview } from '@/games/werewolf/audio/audioPreview';
import { WerewolfAccountStatsSection } from '@/games/werewolf/components/WerewolfAccountStatsSection';
import { werewolfHome } from '@/games/werewolf/home';
import type { AudioPreviewPlayback } from '@/services/infra/AudioService';

interface ClientGameModule {
  readonly home: GameHomeContribution;
  /** Narrated games create a music-settings preview only when that page requests it. */
  readonly loadAudioPreview?: () => Promise<GameAudioPreviewFactory>;
  /** Game-owned statistics, mounted only on the account settings page. */
  readonly AccountStats?: ComponentType<GameStatsProps>;
  /** The initial game selected by the account statistics picker. */
  readonly defaultAccountStats?: true;
  /**
   * Every role portrait the game owns: the pool a gacha card pack's cover is drawn from. Required,
   * so a new game decides it: `[]` while it has no final role art (placeholders never reach a pack).
   */
  readonly rolePortraits: readonly RolePortraitImage[];
}

const CLIENT_GAMES: { readonly [TGameType in GameType]: ClientGameModule } = {
  werewolf: {
    home: werewolfHome,
    loadAudioPreview: async () => createWerewolfAudioPreview,
    AccountStats: WerewolfAccountStatsSection,
    defaultAccountStats: true,
    rolePortraits: WEREWOLF_ROLE_PORTRAIT_IMAGES,
  },
  fibking: {
    home: fibHome,
    AccountStats: FibStatsPanel,
    rolePortraits: FIBKING_ROLE_PORTRAIT_IMAGES,
  },
  pictionary: { home: pictionaryHome, AccountStats: PictionaryStatsPanel, rolePortraits: [] },
  undercover: {
    home: undercoverHome,
    AccountStats: UndercoverStatsPanel,
    rolePortraits: UNDERCOVER_ROLE_PORTRAIT_IMAGES,
  },
  drawguess: { home: drawGuessHome, AccountStats: DrawGuessStatsPanel, rolePortraits: [] },
  storyrelay: { home: storyRelayHome, AccountStats: StoryRelayStatsPanel, rolePortraits: [] },
  avalon: {
    home: avalonHome,
    loadAudioPreview: async () => createAvalonAudioPreview,
    AccountStats: AvalonStatsPanel,
    rolePortraits: AVALON_ROLE_PORTRAIT_IMAGES,
  },
  spotmatch: { home: spotmatchHome, AccountStats: SpotmatchStatsPanel, rolePortraits: [] },
  secrethitler: {
    home: secrethitlerHome,
    AccountStats: SecrethitlerStatsPanel,
    rolePortraits: SECRETHITLER_ROLE_PORTRAIT_IMAGES,
  },
  decrypto: { home: decryptoHome, AccountStats: DecryptoStatsPanel, rolePortraits: [] },
  toolbox: { home: toolboxHome, rolePortraits: [] },
  drawbluff: { home: drawbluffHome, AccountStats: DrawbluffStatsPanel, rolePortraits: [] },
};

export interface ClientGameModeOption extends GameModePresentation {
  readonly gameType: GameType;
}

/** A game's Home presentation (name, cover, icon), including non-production directory entries. */
export function gameModePresentation(gameType: GameType): GameModePresentation {
  return CLIENT_GAMES[gameType].home.mode;
}

/** Resolve a game's localized name, including non-production directory entries. */
export function gameDisplayName(gameType: GameType): string {
  return CLIENT_GAMES[gameType].home.mode.displayName;
}

/**
 * Mode options for the Home picker, in catalog order. Games the registry marks non-production
 * stay joinable by code but are not offered on Home.
 */
export const GAME_MODE_OPTIONS: readonly ClientGameModeOption[] = GAME_TYPES.filter(
  (gameType) => GAME_REGISTRY[gameType].isProduction,
).map((gameType) => ({ gameType, ...CLIENT_GAMES[gameType].home.mode }));

/** Creation options are either in the game picker or directly on Home. */
export const GAME_CREATE_OPTIONS = GAME_MODE_OPTIONS.filter(
  (option) => option.createPlacement !== 'home',
);
export const GAME_HOME_CREATE_OPTIONS = GAME_MODE_OPTIONS.filter(
  (option) => option.createPlacement === 'home',
);

export interface ClientGameAnnouncementTab {
  /** `${gameType}:${tabId}`, unique across the catalog. */
  readonly key: string;
  readonly label: string;
  readonly Content: ComponentType;
}

/** Game-owned announcement modal tabs of production games, in catalog order. */
export const GAME_ANNOUNCEMENT_TABS: readonly ClientGameAnnouncementTab[] = GAME_TYPES.flatMap(
  (gameType) => {
    if (!GAME_REGISTRY[gameType].isProduction) return [];
    const tabs = CLIENT_GAMES[gameType].home.announcementTabs ?? [];
    const tabIds = new Set(tabs.map((tab) => tab.id));
    if (tabIds.size !== tabs.length) {
      throw new Error(`[FAIL-FAST] Duplicate announcement tab id in ${gameType}`);
    }
    return tabs.map((tab) => ({
      key: `${gameType}:${tab.id}`,
      label: tab.label,
      Content: tab.Content,
    }));
  },
);

export interface ClientGameAccountStatsSection {
  readonly gameType: GameType;
  readonly displayName: string;
  readonly isDefault: boolean;
  /**
   * The game's cover on its row of the statistics game sheet; a game without art shows its icon
   * on `coverFill` (GameModePresentation).
   */
  readonly media: OptionMedia;
  readonly Section: ComponentType<GameStatsProps>;
}

/** Game-owned account statistics sections, in catalog order. */
export const GAME_ACCOUNT_STATS_SECTIONS: readonly ClientGameAccountStatsSection[] =
  GAME_TYPES.flatMap((gameType) => {
    const { AccountStats } = CLIENT_GAMES[gameType];
    if (AccountStats === undefined) return [];
    const { mode } = CLIENT_GAMES[gameType].home;
    return [
      {
        gameType,
        displayName: mode.displayName,
        isDefault: CLIENT_GAMES[gameType].defaultAccountStats === true,
        media: { src: mode.artUrl, Icon: mode.Icon, fill: mode.coverFill },
        Section: AccountStats,
      },
    ];
  });

const DEFAULT_ACCOUNT_STATS_SECTION = GAME_ACCOUNT_STATS_SECTIONS.find(
  (section) => section.isDefault,
);
if (DEFAULT_ACCOUNT_STATS_SECTION === undefined) {
  throw new Error('[FAIL-FAST] The game catalog must declare a default account statistics game');
}
export const DEFAULT_GAME_ACCOUNT_STATS_GAME_TYPE = DEFAULT_ACCOUNT_STATS_SECTION.gameType;

export interface ClientGameAudioPreview extends GameAudioPreview {
  readonly gameType: GameType;
}

/** Loads every game-owned audio preview, in catalog order, bound to `audioService`. */
export async function loadClientGameAudioPreviews(
  audioService: AudioPreviewPlayback,
): Promise<readonly ClientGameAudioPreview[]> {
  const previews = await Promise.all(
    GAME_TYPES.map(async (gameType): Promise<ClientGameAudioPreview | null> => {
      const { loadAudioPreview } = CLIENT_GAMES[gameType];
      if (loadAudioPreview === undefined) return null;
      const createPreview = await loadAudioPreview();
      return { gameType, ...createPreview(audioService) };
    }),
  );
  return previews.filter((preview) => preview !== null);
}

export interface ClientGameRolePortrait {
  /** The owning game's name: a card pack's wordmark. */
  readonly displayName: string;
  readonly image: RolePortraitImage;
}

/** Every game-owned role portrait with its game, in catalog order. */
export const GAME_ROLE_PORTRAITS: readonly ClientGameRolePortrait[] = GAME_TYPES.flatMap(
  (gameType) =>
    CLIENT_GAMES[gameType].rolePortraits.map((image) => ({
      displayName: CLIENT_GAMES[gameType].home.mode.displayName,
      image,
    })),
);
if (GAME_ROLE_PORTRAITS.length === 0) {
  throw new Error('[FAIL-FAST] The game catalog declares no role portraits');
}
