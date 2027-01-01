import { Navigate, type RouteObject } from 'react-router';

import { AdminRoot } from '@/app/AdminRoot';
import { AppRoot } from '@/app/AppRoot';
import { RouteErrorPage } from '@/app/RouteErrorPage';
import { DurableObjectsPage } from '@/routes/admin/pages/AccountUsagePage';
import { D1UsagePage } from '@/routes/admin/pages/D1UsagePage';
import { MaintenanceSettingsPage } from '@/routes/admin/pages/MaintenanceSettingsPage';
import { AiPage, GrowthPage, PerformancePage } from '@/routes/admin/pages/MonitoringPages';
import { OverviewPage } from '@/routes/admin/pages/OverviewPage';
import { R2UsagePage } from '@/routes/admin/pages/R2UsagePage';
import { RoomsPage } from '@/routes/admin/pages/RoomsPage';
import { TrafficPage } from '@/routes/admin/pages/TrafficPage';
import { UsersPage } from '@/routes/admin/pages/UsersPage';
import { WordsPage } from '@/routes/admin/pages/WordsPage';
import { SubmissionAgentsPage } from '@/routes/admin/words/SubmissionAgents';
import { AppearancePage } from '@/routes/appearance/AppearancePage';
import { GachaResultBench } from '@/routes/bench/GachaResultBench';
import { SceneBenchPage } from '@/routes/bench/SceneBenchPage';
import { UiGallery } from '@/routes/bench/UiGallery';
import { UiGalleryRanking } from '@/routes/bench/UiGalleryRanking';
import { UiGalleryRoomMenus } from '@/routes/bench/UiGalleryRoomMenus';
import { UiGalleryStageHudDecrypto } from '@/routes/bench/UiGalleryStageHudDecrypto';
import { UiGalleryStageHudSpotmatch } from '@/routes/bench/UiGalleryStageHudSpotmatch';
import { GachaPage } from '@/routes/gacha/GachaPage';
import { GameConfigRoutePage, GameGuideRoutePage } from '@/routes/game/GameRoutePage';
import { GamePickerPage } from '@/routes/games/GamePickerPage';
import { GameTierPage } from '@/routes/games/GameTierPage';
import { HomePage } from '@/routes/home/HomePage';
import { RoomPage, RoomPageError } from '@/routes/room/RoomPage';
import { MusicSettingsPage } from '@/routes/settings/MusicSettingsPage';
import { SettingsPage } from '@/routes/settings/SettingsPage';
import { StatsPage } from '@/routes/settings/StatsPage';
import { ShardExchangePage } from '@/routes/shardExchange/ShardExchangePage';
import { UnlocksPage } from '@/routes/unlocks/UnlocksPage';

/**
 * Route table. Every page is statically imported so it ships in the start-up entry and no
 * navigation waits on a route chunk (docs/web-client-rewrite.md §5.10); paths match the
 * current client, including `/room/:code`.
 */
export const routes: RouteObject[] = [
  {
    path: '/admin',
    Component: AdminRoot,
    // The console's header stays put between its sections: no page push, no page-title focus.
    handle: { page: { transition: 'none', title: false } },
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, Component: OverviewPage },
      { path: 'maintenance', Component: MaintenanceSettingsPage },
      { path: 'users', Component: UsersPage },
      { path: 'rooms', Component: RoomsPage },
      { path: 'words', element: <Navigate to="/admin/words/fibking" replace /> },
      { path: 'words/:game', Component: WordsPage },
      { path: 'agents/:game', Component: SubmissionAgentsPage },
      { path: 'growth', Component: GrowthPage },
      { path: 'performance', Component: PerformancePage },
      { path: 'traffic', Component: TrafficPage },
      { path: 'do', Component: DurableObjectsPage },
      { path: 'd1', Component: D1UsagePage },
      { path: 'r2', Component: R2UsagePage },
      { path: 'ai', Component: AiPage },
    ],
  },
  {
    path: '/',
    element: <AppRoot />,
    errorElement: <RouteErrorPage />,
    children: [
      {
        index: true,
        Component: HomePage,
      },
      {
        path: 'games',
        Component: GamePickerPage,
      },
      {
        path: 'games/:tier',
        Component: GameTierPage,
      },
      {
        path: 'room/:roomCode',
        Component: RoomPage,
        ErrorBoundary: RoomPageError,
        // The room runs its own entrance and live scene; entering or leaving it does not push.
        handle: { page: { transition: 'none', title: false } },
      },
      {
        path: 'game/:gameType/config/:mode/:roomCode?',
        Component: GameConfigRoutePage,
        // `?step=` stacks the board picker and the rules over the configuration.
        handle: { page: { stackParam: 'step' } },
      },
      {
        path: 'game/:gameType/guide/:roomCode?',
        Component: GameGuideRoutePage,
      },
      {
        path: 'settings/music/:roomCode?',
        Component: MusicSettingsPage,
      },
      {
        path: 'settings/stats/:roomCode?',
        Component: StatsPage,
      },
      {
        path: 'settings/:roomCode?',
        Component: SettingsPage,
      },
      {
        path: 'appearance/:roomCode?',
        Component: AppearancePage,
      },
      {
        path: 'unlocks/:roomCode?',
        Component: UnlocksPage,
      },
      {
        path: 'gacha/:roomCode?',
        Component: GachaPage,
      },
      {
        path: 'shard-exchange/:roomCode?',
        Component: ShardExchangePage,
      },
      {
        path: '__bench/scene',
        Component: SceneBenchPage,
        handle: { page: { title: false } },
      },
      {
        path: '__bench/ui',
        Component: UiGallery,
      },
      {
        path: '__bench/ui/room-menu',
        Component: UiGalleryRoomMenus,
        handle: { page: { title: false } },
      },
      {
        path: '__bench/ui/stage-hud/decrypto',
        Component: UiGalleryStageHudDecrypto,
      },
      {
        path: '__bench/ui/stage-hud/spotmatch',
        Component: UiGalleryStageHudSpotmatch,
      },
      {
        path: '__bench/ui/ranking',
        Component: UiGalleryRanking,
        handle: { page: { title: false } },
      },
      {
        path: '__bench/gacha-result',
        Component: GachaResultBench,
        handle: { page: { title: false } },
      },
    ],
  },
];
