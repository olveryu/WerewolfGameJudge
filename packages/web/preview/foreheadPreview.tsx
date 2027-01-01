import {
  FOREHEAD_STATE_CODEC,
  foreheadEngine,
  type ForeheadState,
  projectForeheadStateForUser,
} from '@game-judge/game-engine/games/forehead/public';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useMemo } from 'react';
import { MemoryRouter, Route, Routes, useNavigate, useParams } from 'react-router';

import { AlertHostSlot } from '@/components/AlertHostSlot';
import { AppToaster } from '@/components/AppToaster';
import { createRulesGuideScreen } from '@/components/RulesGuidePage';
import { AuthProvider, useAuthContext } from '@/contexts/AuthContext';
import { ServiceProvider } from '@/contexts/ServiceContext';
import { AssistantOverlay } from '@/features/assistant/components/AssistantOverlay';
import { createGameConfigDefiner } from '@/features/room/config/createGameConfigScreen';
import { useRoomLinkSnapshot } from '@/features/room/controllers/useRoomLinkSnapshot';
import { foreheadAssistant } from '@/games/forehead/assistant';
import { foreheadHome } from '@/games/forehead/home';
import type { ForeheadRoomSession } from '@/games/forehead/model/ForeheadRoomSession';
import { defineForeheadConfig } from '@/games/forehead/module';
import { foreheadReview } from '@/games/forehead/review/foreheadReview';
import { ForeheadRoomScreen } from '@/games/forehead/room/ForeheadRoomScreen';
import { FOREHEAD_RULES } from '@/games/forehead/rules';
import { gameConfigFrame } from '@/games/model/defineClientGameModule';
import { GamePickerPage } from '@/routes/games/GamePickerPage';
import { GameTierPage } from '@/routes/games/GameTierPage';
import { HomePage } from '@/routes/home/HomePage';
import {
  answerForeheadTestAsk,
  buildForeheadTestLobby,
  endForeheadTestGame,
  getForeheadTestMiss,
  passForeheadTurnTo,
  playForeheadTestMove,
  removeForeheadTestSeat,
  setForeheadTestMarks,
  startForeheadTestGame,
  tieForeheadTestGame,
  voidForeheadTestGame,
} from '@/test-utils/foreheadState';
import { showNoticeToast } from '@/utils/alertPresets';

import { createPreviewRoomLink, createPreviewServices } from './offlineServices';
import type { PreviewGame, PreviewPage } from './previewGames';

const ForeheadGuidePage = createRulesGuideScreen(FOREHEAD_RULES);

/** 1号 (the host) acts, 2号 is `u1`, 3号 and 4号 are test seats the host can control. */
const buildHostTurn = () => startForeheadTestGame(buildForeheadTestLobby(), 0);

/** Three seats have crossed cards out: the count shows beside each of them in 看身份. */
function buildMarkedTable(): ForeheadState {
  const playing = buildHostTurn();
  return [0, 1, 2].reduce(
    (state, seat) => setForeheadTestMarks(state, seat, [getForeheadTestMiss(state, seat)]),
    playing,
  );
}

const scenarios = new Map<string, { readonly label: string; readonly build: () => ForeheadState }>([
  ['lobby', { label: '准备中', build: () => buildForeheadTestLobby() }],
  [
    'packs',
    {
      label: '准备中，三个词库',
      build: () => buildForeheadTestLobby({ themes: ['animals', 'objects', 'jobs'] }),
    },
  ],
  ['playing', { label: '1号行动：问', build: buildHostTurn }],
  ['guessing', { label: '1号行动：猜', build: () => answerForeheadTestAsk(buildHostTurn(), true) }],
  ['marked', { label: '三人排除过牌', build: buildMarkedTable }],
  ['waiting', { label: '2号行动，1号等待', build: () => passForeheadTurnTo(buildHostTurn(), 1) }],
  [
    'missed',
    {
      label: '1号猜错后再行动',
      build: () => passForeheadTurnTo(playForeheadTestMove(buildHostTurn(), 'miss'), 0),
    },
  ],
  ['solved', { label: '1号已猜中', build: () => playForeheadTestMove(buildHostTurn(), 'solve') }],
  ['removed', { label: '2号被移出', build: () => removeForeheadTestSeat(buildHostTurn(), 1) }],
  ['botTurn', { label: '3号测试席行动', build: () => passForeheadTurnTo(buildHostTurn(), 2) }],
  [
    'eight',
    {
      label: '八人局，三个词库',
      build: () =>
        startForeheadTestGame(
          buildForeheadTestLobby({
            players: 8,
            humans: 8,
            themes: ['animals', 'objects', 'jobs'],
          }),
          0,
        ),
    },
  ],
  ['ended', { label: '已结束', build: () => endForeheadTestGame(buildHostTurn()) }],
  [
    'tie',
    {
      label: '并列第一',
      build: () =>
        tieForeheadTestGame(startForeheadTestGame(buildForeheadTestLobby({ humans: 4 }))),
    },
  ],
  [
    'void',
    {
      label: '无人猜中',
      build: () =>
        voidForeheadTestGame(startForeheadTestGame(buildForeheadTestLobby({ humans: 0 }))),
    },
  ],
]);
const viewerOptions = [
  { id: 'host', label: '1号（房主）' },
  { id: 'u1', label: '2号' },
  { id: 'spectator', label: '观众' },
] as const;
const ConfigScreen = defineForeheadConfig(
  createGameConfigDefiner('forehead', gameConfigFrame(foreheadHome.mode)),
);
const room = {
  roomCode: '1234',
  roomId: 'preview-room',
  gameType: 'forehead',
  hostUserId: 'host',
  createdAt: new Date('2026-01-01T00:00:00Z'),
} as const;

function readScenario(phase: string): ForeheadState {
  const scenario = scenarios.get(phase);
  if (scenario === undefined) throw new Error(`Unknown 猜猜我是谁 preview phase: ${phase}`);
  return scenario.build();
}

function unsupported() {
  showNoticeToast('离线预览', '此入口尚未接入预览，不会连接真实服务。');
}

function PreviewRoutes({ link }: { readonly link: ForeheadRoomSession }) {
  const navigate = useNavigate();
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/games" element={<GamePickerPage />} />
      <Route path="/games/:tier" element={<GameTierPage />} />
      <Route path="/game/:gameType/config/:mode/:roomCode?" element={<ConfigRoute link={link} />} />
      <Route path="/game/forehead/guide/:roomCode?" element={<ForeheadGuidePage />} />
      <Route
        path="/room/:roomCode"
        element={
          <ForeheadRoomScreen
            room={room}
            entryReason={null}
            session={link}
            review={foreheadReview}
            onOpenMusicSettings={unsupported}
            onOpenRoomSettings={() => void navigate('/game/forehead/config/edit/1234')}
            onOpenUserSettings={unsupported}
          />
        }
      />
      <Route path="*" element={<p>此页面尚未接入离线预览。</p>} />
    </Routes>
  );
}

function ConfigRoute({ link }: { readonly link: ForeheadRoomSession }) {
  const { gameType } = useParams();
  if (gameType !== 'forehead') return <p>该游戏尚未接入离线预览。</p>;
  return <ConfigScreen session={link} />;
}

function AuthenticatedPreviewRoutes({ link }: { readonly link: ForeheadRoomSession }) {
  const snapshot = useRoomLinkSnapshot(link);
  const { loading, error, user } = useAuthContext();
  if (loading) return <p>正在加载预览账号…</p>;
  if (error !== null || user === null) throw new Error(error ?? '预览账号未就绪');
  return (
    <>
      <PreviewRoutes link={link} />
      <AssistantOverlay
        gameType="forehead"
        session={link}
        room={snapshot}
        assistant={foreheadAssistant}
      />
    </>
  );
}

const pagePaths: Record<PreviewPage, string> = {
  home: '/',
  config: '/game/forehead/config/create',
  room: '/room/1234',
};

/** Renders the real 猜猜我是谁 pages against an in-memory room driven by the real engine. */
function ForeheadPreviewScreen({
  phase,
  viewer,
  page,
}: {
  readonly phase: string;
  readonly viewer: string;
  readonly page: PreviewPage;
}) {
  if (!viewerOptions.some((option) => option.id === viewer))
    throw new Error(`Unknown 猜猜我是谁 preview viewer: ${viewer}`);
  const services = useMemo(() => createPreviewServices(viewer), [viewer]);
  const queryClient = useMemo(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    [],
  );
  const link = useMemo(
    () =>
      createPreviewRoomLink({
        initialState: readScenario(phase),
        identity: { room, userId: viewer },
        engine: foreheadEngine,
        codec: FOREHEAD_STATE_CODEC,
        describe: ({ phase, roster }) => {
          if (phase.kind !== 'playing') return { stage: phase.kind };
          const { order, cursor, turnSequence, step } = phase.match;
          const seat = order[cursor];
          if (seat === undefined) throw new Error('缺少行动座位');
          const member = roster[seat];
          return {
            stage: `playing:${turnSequence}:${step}`,
            pending: member && 'userId' in member ? [member.userId] : ['host'],
          };
        },
        project: (state) => projectForeheadStateForUser(state, viewer),
      }),
    [phase, viewer],
  );
  return (
    <QueryClientProvider client={queryClient}>
      <ServiceProvider services={services}>
        <MemoryRouter initialEntries={[pagePaths[page]]}>
          <AuthProvider key={viewer}>
            <div className="preview-content">
              <AuthenticatedPreviewRoutes link={link} />
            </div>
            <AlertHostSlot />
            <AppToaster />
          </AuthProvider>
        </MemoryRouter>
      </ServiceProvider>
    </QueryClientProvider>
  );
}

/** 猜猜我是谁's real screens and engine-built scenarios for the shared preview host. */
export const foreheadPreview: PreviewGame = {
  id: 'forehead',
  buildState: readScenario,
  label: '猜猜我是谁',
  phases: Array.from(scenarios, ([id, { label }]) => ({ id, label })),
  viewers: () => viewerOptions,
  supportsPopulation: false,
  Screen: ForeheadPreviewScreen,
};
