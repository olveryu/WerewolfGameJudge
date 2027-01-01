import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Suspense, use, useState, useSyncExternalStore } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';

import { AlertHostSlot } from '@/components/AlertHostSlot';
import { AppToaster } from '@/components/AppToaster';
import { AuthProvider, useAuthContext } from '@/contexts/AuthContext';
import { ServiceProvider } from '@/contexts/ServiceContext';
import { gameDisplayName } from '@/games/catalog';
import { createClientGameModules } from '@/games/clientModules';
import type { ClientGameModule } from '@/games/model/ClientGameModule';
import type { RoomLinkFactory } from '@/platform/realtime/RoomLinkFactory';
import { GamePickerPage } from '@/routes/games/GamePickerPage';
import { GameTierPage } from '@/routes/games/GameTierPage';
import { HomePage } from '@/routes/home/HomePage';
import { AudioService } from '@/services/infra/AudioService';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import { createPreviewServices, type PreviewEngine, projectedLink } from './offlineServices';
import type { PreviewGame } from './previewGames';
import { roomObservation } from './roomObservation';
import { roomReference, roomReferences } from './roomReferences';
import { connectSession, createSession, type SceneStatus, type Session } from './session';

export class SilentAudio extends AudioService {
  override async playClip() {}
  override preloadClips() {}
  override startBgm() {}
  override prepareBgm() {
    return () => undefined;
  }
}

type State = BaseGameState<GameType>;
type Room = State & { roomId: string; createdAt: Date };
function Pages({
  loadingModule,
  room,
  session,
  recipe,
}: {
  loadingModule: Promise<ClientGameModule>;
  room: Room;
  session: Session;
  recipe: string;
}) {
  const module = use(loadingModule);
  const Assistant = module.assistantOverlay;
  const { loading, error, user } = useAuthContext();
  const navigate = useNavigate();
  const location = useLocation();
  const state = useSyncExternalStore(session.subscribe, () => session.read().state);
  if (loading) return <p>正在加载预览账号…</p>;
  if (error !== null || !user) throw new Error(error ?? '预览账号未就绪');
  const unsupported = () => showNoticeToast('离线预览', '此操作需要真实服务。');
  return (
    <>
      <output
        hidden
        data-testid={TESTIDS.playgroundProjection}
        data-preview-projection={JSON.stringify({
          ...roomObservation(state, user.id),
          recipe,
          route: location.pathname,
        })}
      />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/games" element={<GamePickerPage />} />
        <Route path="/games/:tier" element={<GameTierPage />} />
        <Route
          path="/game/:gameType/config/:mode/:roomCode?"
          element={<module.navigation.config.Screen />}
        />
        <Route
          path="/game/:gameType/guide/:roomCode?"
          element={<module.navigation.guide.Screen />}
        />
        <Route
          path="/room/:roomCode"
          element={
            <module.roomScreen
              room={room}
              entryReason={null}
              onOpenMusicSettings={unsupported}
              onOpenUserSettings={unsupported}
              onOpenRoomSettings={() =>
                void navigate(`/game/${room.gameType}/config/edit/${room.roomCode}`)
              }
            />
          }
        />
        <Route path="*" element={<p>请从工作台切换页面。</p>} />
      </Routes>
      {Assistant && <Assistant />}
    </>
  );
}

type SeatedState = State & { readonly roster: Readonly<Record<number, object | null | undefined>> };
export interface Scenario<T> {
  readonly id: string;
  readonly label: string;
  readonly build: () => T;
  readonly actorSeat?: () => number;
}

/** Reuse the actual client factory, including its wire decoder and per-user projection. */
export function enginePreview<T extends SeatedState, E>(
  engine: PreviewEngine<T, object, E> & { gameType: T['gameType'] },
  codec: { parse(raw: unknown): T },
  scenarios: readonly Scenario<T>[],
  describe: (state: T) => SceneStatus,
  seatLabel?: (state: T, seat: number) => string,
): PreviewGame & { buildState: (phase: string) => T } {
  const fixtures = new Map<string, T>();
  const references = roomReferences(engine.gameType);
  const registered = new Map(
    references.map(({ id }) => [id, () => roomReference(engine.gameType, id)]),
  );
  const fixedTimes = new Map<string, number>();
  const preferredViewers = new Map<string, string>();
  function fixture(id: string) {
    const cached = fixtures.get(id);
    if (cached) return cached;
    const reference = registered.get(id)?.();
    if (reference) {
      const state = codec.parse({ ...reference.state, roomCode: '4827' });
      if (reference.identity.viewerUserId)
        preferredViewers.set(id, reference.identity.viewerUserId);
      if (reference.countdownCaptureAtMs !== null)
        fixedTimes.set(id, reference.countdownCaptureAtMs);
      fixtures.set(id, state);
      return state;
    }
    const scene = scenarios.find((item) => item.id === id);
    if (!scene) throw new Error(`未知场景 ${id}`);
    // Test fixtures may use alphabetic room codes, but the client's recent-room store requires digits.
    const state = { ...scene.build(), roomCode: '1234' };
    fixtures.set(id, state);
    return state;
  }
  return {
    id: engine.gameType,
    buildState: fixture,
    label: gameDisplayName(engine.gameType),
    phases: scenarios,
    references,
    supportsPopulation: false,
    viewers(phase) {
      const state = fixture(phase);
      const viewers = [{ id: state.hostUserId, label: '房主' }];
      for (const [key, member] of Object.entries(state.roster)) {
        if (!member || !('userId' in member) || typeof member.userId !== 'string') continue;
        const seat = Number(key);
        const label = `${seat + 1}号 ${seatLabel?.(state, seat) ?? ''}`;
        if (member.userId === state.hostUserId)
          viewers[0] = { id: state.hostUserId, label: `${label} 房主` };
        else viewers.push({ id: member.userId, label });
      }
      const preferred = preferredViewers.get(phase);
      if (preferred) {
        if (!viewers.some((option) => option.id === preferred))
          throw new Error(`Missing viewer: ${phase}`);
        viewers.sort((a, b) => Number(b.id === preferred) - Number(a.id === preferred));
      }
      const seat = scenarios.find((item) => item.id === phase)?.actorSeat?.();
      if (seat !== undefined) {
        const actor = state.roster[seat];
        if (!actor || !('userId' in actor) || typeof actor.userId !== 'string') {
          throw new Error(`${phase}: missing actor at seat ${seat}`);
        }
        viewers.sort((a, b) => Number(b.id === actor.userId) - Number(a.id === actor.userId));
      }
      return [...viewers, { id: 'preview-observer', label: '观众' }];
    },
    Screen({ phase, viewer, page }) {
      const [{ services, client, room, loadingModule, session, recipe }] = useState(() => {
        const initial = fixture(phase);
        const { gameType, roomCode, hostUserId } = initial;
        const room = {
          gameType,
          roomCode,
          hostUserId,
          roomId: 'preview-room',
          createdAt: new Date(0),
        };
        const session = connectSession(() => {
          const at = describe(initial).timer?.at;
          return createSession(
            initial,
            engine,
            describe,
            'fixture',
            fixedTimes.get(phase) ?? (at === undefined ? 1_000_000 : Math.max(0, at - 1000)),
          );
        });
        const roomLinks: RoomLinkFactory = {
          create(codec) {
            if (codec.gameType !== gameType) throw new Error('预览游戏不匹配');
            return projectedLink(
              session,
              { room: { ...room, gameType: codec.gameType }, userId: viewer },
              (raw) => codec.parse(raw, viewer),
            );
          },
          releaseOutside: () => undefined,
        };
        const modules = createClientGameModules(async () => ({
          roomLinks,
          audioService: new SilentAudio(),
        }));
        return {
          room,
          session,
          recipe: phase,
          services: createPreviewServices(viewer),
          client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
          loadingModule: modules.load(gameType),
        };
      });
      const paths = {
        home: '/',
        config: `/game/${room.gameType}/config/create`,
        room: `/room/${room.roomCode}`,
      };
      return (
        <QueryClientProvider client={client}>
          <ServiceProvider services={services}>
            <MemoryRouter initialEntries={[paths[page]]}>
              <AuthProvider>
                <div className="preview-content">
                  <Suspense fallback={<p>正在载入场景…</p>}>
                    <Pages
                      room={room}
                      loadingModule={loadingModule}
                      session={session}
                      recipe={recipe}
                    />
                  </Suspense>
                </div>
                <AlertHostSlot />
                <AppToaster />
              </AuthProvider>
            </MemoryRouter>
          </ServiceProvider>
        </QueryClientProvider>
      );
    },
  };
}
