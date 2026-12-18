import {
  drawbluffEngine,
  type DrawbluffState,
  type DrawbluffView,
  getDrawbluffUserSeat,
  projectDrawbluffStateForUser,
} from '@game-judge/game-engine/games/drawbluff/public';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useMemo } from 'react';
import { MemoryRouter, Route, Routes, useNavigate, useParams } from 'react-router';

import { AlertHostSlot } from '@/components/AlertHostSlot';
import { createRulesGuideScreen } from '@/components/RulesGuidePage';
import { AuthProvider, useAuthContext } from '@/contexts/AuthContext';
import { ServiceProvider } from '@/contexts/ServiceContext';
import type { DrawingMediaTransport } from '@/features/drawing/services/createDrawingMediaTransport';
import { createGameConfigDefiner } from '@/features/room/config/createGameConfigScreen';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { drawbluffHome } from '@/games/drawbluff/home';
import type { DrawbluffRoomSession } from '@/games/drawbluff/model/DrawbluffRoomSession';
import { defineDrawbluffConfig } from '@/games/drawbluff/module';
import { createDrawbluffReview } from '@/games/drawbluff/review/drawbluffReview';
import { DrawbluffRoomScreen } from '@/games/drawbluff/room/DrawbluffRoomScreen';
import { DRAWBLUFF_RULES } from '@/games/drawbluff/rules';
import { gameConfigFrame } from '@/games/model/defineClientGameModule';
import { GamePickerPage } from '@/routes/games/GamePickerPage';
import { GameTierPage } from '@/routes/games/GameTierPage';
import { HomePage } from '@/routes/home/HomePage';
import {
  buildDrawbluffTestLobby,
  endDrawbluffTestGame,
  playDrawbluffTestGameToStage,
  startDrawbluffTestGame,
} from '@/test-utils/drawbluffState';
import { showNoticeToast } from '@/utils/alertPresets';

import { createPreviewRoomLink, createPreviewServices } from './offlineServices';
import type { PreviewGame, PreviewPage } from './previewGames';

const DrawbluffGuidePage = createRulesGuideScreen(DRAWBLUFF_RULES);

const scenarios = new Map<string, { readonly label: string; readonly build: () => DrawbluffState }>(
  [
    ['lobby', { label: '准备中', build: buildDrawbluffTestLobby }],
    [
      'playing',
      { label: '准备题目', build: () => startDrawbluffTestGame(buildDrawbluffTestLobby()) },
    ],
    ...(['wordSelect', 'drawing', 'writing', 'voting', 'reveal'] as const).map(
      (stage) =>
        [
          stage,
          {
            label: {
              wordSelect: '选词',
              drawing: '作画',
              writing: '编答案',
              voting: '投票',
              reveal: '揭晓',
            }[stage],
            build: () =>
              playDrawbluffTestGameToStage(
                startDrawbluffTestGame(buildDrawbluffTestLobby()),
                stage,
              ),
          },
        ] as const,
    ),
    [
      'ended',
      {
        label: '已结束',
        build: () => endDrawbluffTestGame(startDrawbluffTestGame(buildDrawbluffTestLobby())),
      },
    ],
  ],
);
const viewerOptions = [
  { id: 'host', label: '1号（房主）' },
  { id: 'u1', label: '2号' },
  { id: 'spectator', label: '观众' },
] as const;
const ConfigScreen = defineDrawbluffConfig(
  createGameConfigDefiner('drawbluff', gameConfigFrame(drawbluffHome.mode)),
);
const room = {
  roomCode: '1234',
  roomId: 'preview-room',
  gameType: 'drawbluff',
  hostUserId: 'host',
  createdAt: new Date('2026-01-01T00:00:00Z'),
} as const;

function readScenario(phase: string): DrawbluffState {
  const scenario = scenarios.get(phase);
  if (scenario === undefined) throw new Error(`Unknown 画里有话 preview phase: ${phase}`);
  return scenario.build();
}

function unsupported() {
  showNoticeToast('离线预览', '此入口尚未接入预览，不会连接真实服务。');
}

interface PreviewRoomProps {
  readonly link: DrawbluffRoomSession;
  readonly media: DrawingMediaTransport<DrawbluffView>;
  readonly review: RoomReviewContribution<DrawbluffView>;
}

function PreviewRoutes({ link, media, review }: PreviewRoomProps) {
  const navigate = useNavigate();
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/games" element={<GamePickerPage />} />
      <Route path="/games/:tier" element={<GameTierPage />} />
      <Route path="/game/:gameType/config/:mode/:roomCode?" element={<ConfigRoute link={link} />} />
      <Route path="/game/drawbluff/guide/:roomCode?" element={<DrawbluffGuidePage />} />
      <Route
        path="/room/:roomCode"
        element={
          <DrawbluffRoomScreen
            room={room}
            entryReason={null}
            session={link}
            review={review}
            media={media}
            onOpenMusicSettings={unsupported}
            onOpenRoomSettings={() => void navigate('/game/drawbluff/config/edit/1234')}
            onOpenUserSettings={unsupported}
          />
        }
      />
      <Route path="*" element={<p role="status">此页面尚未接入离线预览。</p>} />
    </Routes>
  );
}

function ConfigRoute({ link }: { readonly link: DrawbluffRoomSession }) {
  const { gameType } = useParams();
  if (gameType !== 'drawbluff') return <p role="status">该游戏尚未接入离线预览。</p>;
  return <ConfigScreen session={link} />;
}

function AuthenticatedPreviewRoutes({ link, media, review }: PreviewRoomProps) {
  const { loading, error, user } = useAuthContext();
  if (loading) return <p role="status">正在加载预览账号…</p>;
  if (error !== null || user === null) throw new Error(error ?? '预览账号未就绪');
  return <PreviewRoutes link={link} media={media} review={review} />;
}

const pagePaths: Record<PreviewPage, string> = {
  home: '/',
  config: '/game/drawbluff/config/create',
  room: '/room/1234',
};

/** Renders the real 画里有话 pages against an in-memory room driven by the real engine. */
function DrawbluffPreviewScreen({
  phase,
  viewer,
  page,
}: {
  readonly phase: string;
  readonly viewer: string;
  readonly page: PreviewPage;
}) {
  if (!viewerOptions.some((option) => option.id === viewer))
    throw new Error(`Unknown 画里有话 preview viewer: ${viewer}`);
  const services = useMemo(() => createPreviewServices(viewer), [viewer]);
  const queryClient = useMemo(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    [],
  );
  const initialState = useMemo(() => readScenario(phase), [phase]);
  const link = useMemo(
    () =>
      createPreviewRoomLink({
        initialState,
        identity: { room, userId: viewer },
        engine: drawbluffEngine,
        project: (state) => projectDrawbluffStateForUser(state, viewer),
      }),
    [initialState, viewer],
  );
  const media = useMemo<DrawingMediaTransport<DrawbluffView>>(() => {
    const pictures = new Map<string, string>();
    const seededEntries = new Set([
      ...(initialState.match?.artworks ?? []).flatMap((artwork) =>
        artwork.media === null ? [] : [artwork.media.entryId],
      ),
      ...(initialState.match?.history ?? []).flatMap((item) =>
        item.artwork.media === null ? [] : [item.artwork.media.entryId],
      ),
    ]);
    const sample = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 768"><rect width="1024" height="768" fill="white"/><ellipse cx="517" cy="396" rx="138" ry="196" fill="none" stroke="#F5C542" stroke-width="30"/><ellipse cx="512" cy="200" rx="328" ry="123" fill="none" stroke="#3478F6" stroke-width="14"/><path d="M512 192v320" stroke="#171717" stroke-width="5"/><circle cx="456" cy="354" r="7"/><circle cx="568" cy="354" r="7"/></svg>')}`;
    return {
      readDrawingDataUri: async (_roomCode, entryId) => {
        const picture = pictures.get(entryId);
        if (picture !== undefined) return picture;
        if (seededEntries.has(entryId)) return sample;
        throw new Error(`Unknown preview drawing: ${entryId}`);
      },
      uploadDrawing: async (_roomCode, submissionId, png, controlledSeat) => {
        const snapshot = link.getSnapshot();
        if (snapshot.phase !== 'ready') throw new Error('预览房间未就绪');
        const state = snapshot.room.state;
        const seat = controlledSeat ?? getDrawbluffUserSeat(state, viewer);
        const match = state.match;
        if (seat === null || match === null) throw new Error('预览画作没有对应席位');
        const reservation = match.privatePictures.find(
          (item) => item.artistSeat === seat,
        )?.reservation;
        if (
          reservation === undefined ||
          reservation === null ||
          reservation.submissionId !== submissionId
        )
          throw new Error('预览画作预留无效');
        const bytes = new Uint8Array(await png.arrayBuffer());
        let binary = '';
        for (let offset = 0; offset < bytes.length; offset += 32_768)
          binary += String.fromCharCode(...bytes.subarray(offset, offset + 32_768));
        pictures.set(reservation.entryId, `data:image/png;base64,${globalThis.btoa(binary)}`);
        return link.dispatchSystem(
          {
            type: 'drawbluff.drawing.committed',
            gameSequence: state.gameSequence,
            round: match.round,
            seat,
            media: {
              entryId: reservation.entryId,
              objectKey: `preview/${submissionId}`,
              byteLength: bytes.length,
              sha256: 'a'.repeat(64),
            },
          },
          `drawbluff-media-commit:${submissionId}`,
        );
      },
    };
  }, [initialState, link, viewer]);
  const review = useMemo(() => createDrawbluffReview(media), [media]);
  return (
    <QueryClientProvider client={queryClient}>
      <ServiceProvider services={services}>
        <MemoryRouter initialEntries={[pagePaths[page]]}>
          <AuthProvider key={viewer}>
            <div className="preview-content">
              <AuthenticatedPreviewRoutes link={link} media={media} review={review} />
            </div>
            <AlertHostSlot />
          </AuthProvider>
        </MemoryRouter>
      </ServiceProvider>
    </QueryClientProvider>
  );
}

/** 画里有话's real screens and engine-built scenarios for the shared preview host. */
export const drawbluffPreview: PreviewGame = {
  id: 'drawbluff',
  label: '画里有话',
  phases: Array.from(scenarios, ([id, { label }]) => ({ id, label })),
  viewers: () => viewerOptions,
  supportsPopulation: false,
  Screen: DrawbluffPreviewScreen,
};
