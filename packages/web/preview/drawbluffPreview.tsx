import {
  DRAWBLUFF_STATE_CODEC,
  drawbluffEngine,
  type DrawbluffState,
  type DrawbluffView,
  getDrawbluffUserSeat,
  projectDrawbluffStateForUser,
} from '@game-judge/game-engine/games/drawbluff/public';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useMemo } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';

import { AlertHostSlot } from '@/components/AlertHostSlot';
import { createRulesGuideScreen } from '@/components/RulesGuidePage';
import { AuthProvider, useAuthContext } from '@/contexts/AuthContext';
import { ServiceProvider } from '@/contexts/ServiceContext';
import { AssistantOverlay } from '@/features/assistant/components/AssistantOverlay';
import type { DrawingMediaTransport } from '@/features/drawing/services/createDrawingMediaTransport';
import { createGameConfigDefiner } from '@/features/room/config/createGameConfigScreen';
import { useRoomLinkSnapshot } from '@/features/room/controllers/useRoomLinkSnapshot';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { openLocalWork, workScope } from '@/features/room/services/localWork';
import { drawbluffAssistant } from '@/games/drawbluff/assistant';
import { drawbluffHome } from '@/games/drawbluff/home';
import type { DrawbluffRoomSession } from '@/games/drawbluff/model/DrawbluffRoomSession';
import { defineDrawbluffConfig } from '@/games/drawbluff/module';
import { createDrawbluffReview } from '@/games/drawbluff/review/drawbluffReview';
import { DrawbluffRoomScreen } from '@/games/drawbluff/room/DrawbluffRoomScreen';
import { DRAWBLUFF_RULES } from '@/games/drawbluff/rules';
import { gameConfigFrame } from '@/games/model/defineClientGameModule';
import { ApiError } from '@/platform/http/ApiError';
import { GamePickerPage } from '@/routes/games/GamePickerPage';
import { GameTierPage } from '@/routes/games/GameTierPage';
import { HomePage } from '@/routes/home/HomePage';
import {
  buildDrawbluffTestLobby,
  playDrawbluffTestGameToStage,
  startDrawbluffTestGame,
} from '@/test-utils/drawbluffState';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import { buildDrawbluffReference } from './drawbluffReferences';
import { drawbluffScene, drawbluffScenes } from './drawbluffScenes';
import { drawingSample, filePreviewReplay, replaySampleReference, storePng } from './drawing';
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
        build: () =>
          playDrawbluffTestGameToStage(startDrawbluffTestGame(buildDrawbluffTestLobby()), 'ended', {
            replay: replaySampleReference,
          }),
      },
    ],
  ],
);
for (const [id, [label]] of Object.entries(drawbluffScenes)) {
  if (!drawbluffScene(id)) throw new Error(`Unknown drawbluff reference ${id}`);
  scenarios.set(`ref-${id}`, { label, build: () => buildDrawbluffReference(id) });
}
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

/** Readiness is shared, but only the author's preview document owns the answer. */
export function seedReadyAnswer() {
  const state = buildDrawbluffReference('answer-submitted');
  const { match, gameSequence } = state;
  const viewer = drawbluffScenes['answer-submitted'][2];
  const seat = getDrawbluffUserSeat(state, viewer);
  if (!match || seat === null || !match.readySeats.includes(seat))
    throw new Error('Expected a ready answer author');
  const scope = workScope(
    'drawbluff',
    room.roomId,
    viewer,
    gameSequence,
    match.round,
    match.pictureIndex,
    match.stage,
  );
  const answer = { kind: 'text', text: '一只在跳绳的猫' } as const;
  openLocalWork(scope, seat, answer).start();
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

function AuthenticatedPreviewRoutes({
  link,
  media,
  review,
  recipe,
}: PreviewRoomProps & { recipe: string }) {
  const { loading, error, user } = useAuthContext();
  const location = useLocation();
  const snapshot = useRoomLinkSnapshot(link);
  if (loading) return <p role="status">正在加载预览账号…</p>;
  if (error !== null || user === null) throw new Error(error ?? '预览账号未就绪');
  if (snapshot.phase !== 'ready') throw new Error('预览房间未就绪');
  const state = snapshot.room.state;
  const seat = getDrawbluffUserSeat(state, user.id);
  return (
    <>
      <output
        hidden
        data-testid={TESTIDS.playgroundProjection}
        data-preview-projection={JSON.stringify({
          recipe,
          group: state.gameType,
          scene: state.match?.stage ?? state.phase.kind,
          actor:
            user.id === state.hostUserId
              ? seat === null
                ? 'host-spectator'
                : 'host'
              : seat === null
                ? 'spectator'
                : 'player',
          seat,
          route: location.pathname,
          viewer: user.id,
        })}
      />
      <PreviewRoutes link={link} media={media} review={review} />
      <AssistantOverlay
        gameType="drawbluff"
        session={link}
        room={snapshot}
        assistant={drawbluffAssistant}
      />
    </>
  );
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
        codec: DRAWBLUFF_STATE_CODEC,
        describe: ({ phase, match }) => ({
          stage: `${phase.kind}:${match?.stage}:${match?.pictureIndex}`,
          timer:
            match?.deadlineAt == null
              ? undefined
              : { at: match.deadlineAt, command: { type: 'drawbluff.phase.settleExpired' } },
        }),
        project: (state) => projectDrawbluffStateForUser(state, viewer),
      }),
    [initialState, viewer],
  );
  const media = useMemo<DrawingMediaTransport<DrawbluffView>>(() => {
    const pictures = window.previewSession?.pictures ?? new Map<string, string>();
    const seededEntries = new Set([
      ...(initialState.match?.artworks ?? []).flatMap((artwork) =>
        artwork.media === null ? [] : [artwork.media.entryId],
      ),
      ...(initialState.match?.history ?? []).flatMap((item) =>
        item.artwork.media === null ? [] : [item.artwork.media.entryId],
      ),
    ]);
    return {
      readDrawingDataUri: async (roomCode, entryId) => {
        if (phase === 'ref-answer-drawing-failed') {
          throw new ApiError({
            kind: 'network',
            path: `/api/games/drawbluff/rooms/${encodeURIComponent(roomCode)}/media/${encodeURIComponent(entryId)}`,
          });
        }
        const picture = pictures.get(entryId);
        if (picture !== undefined) return picture;
        if (seededEntries.has(entryId)) return drawingSample;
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
        storePng(pictures, reservation.entryId, bytes);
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
              replay: filePreviewReplay(submissionId, reservation.entryId),
            },
          },
          `drawbluff-media-commit:${submissionId}`,
        );
      },
    };
  }, [initialState, link, viewer, phase]);
  const review = useMemo(() => createDrawbluffReview(media), [media]);
  return (
    <QueryClientProvider client={queryClient}>
      <ServiceProvider services={services}>
        <MemoryRouter initialEntries={[pagePaths[page]]}>
          <AuthProvider key={viewer}>
            <div className="preview-content">
              <AuthenticatedPreviewRoutes
                link={link}
                media={media}
                review={review}
                recipe={phase}
              />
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
  buildState: readScenario,
  label: '画里有话',
  phases: Array.from(scenarios, ([id, { label }]) => ({ id, label })),
  viewers: (phase) => {
    if (!phase.startsWith('ref-')) return viewerOptions;
    const id = phase.slice(4);
    if (!drawbluffScene(id)) throw new Error(`Unknown scene: ${phase}`);
    const [, , viewer, seat] = drawbluffScenes[id];
    return [
      {
        id: viewer,
        label:
          viewer === 'spectator'
            ? '观众'
            : seat === null
              ? '房主（旁观）'
              : `${seat + 1}号${viewer === 'host' ? '（房主）' : ''}`,
      },
    ];
  },
  supportsPopulation: false,
  Screen: DrawbluffPreviewScreen,
};
