import {
  projectSecrethitlerStateForUser,
  SECRETHITLER_STATE_CODEC,
  secrethitlerActionId,
  secrethitlerEngine,
  type SecrethitlerPhaseKind,
} from '@game-judge/game-engine/games/secrethitler/public';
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
import { gameConfigFrame } from '@/games/model/defineClientGameModule';
import { secrethitlerAssistant } from '@/games/secrethitler/assistant/secrethitlerAssistant';
import { getSecrethitlerIdentityName } from '@/games/secrethitler/components/SecrethitlerRoleCardAdapter';
import { secrethitlerHome } from '@/games/secrethitler/home';
import type { SecrethitlerRoomSession } from '@/games/secrethitler/model/SecrethitlerRoomSession';
import { defineSecrethitlerConfig } from '@/games/secrethitler/module';
import { secrethitlerReview } from '@/games/secrethitler/review/secrethitlerReview';
import { SECRETHITLER_PHASE_LABELS } from '@/games/secrethitler/room/secrethitlerPresentation';
import { SecrethitlerRoomScreen } from '@/games/secrethitler/room/SecrethitlerRoomScreen';
import { SECRETHITLER_RULES } from '@/games/secrethitler/rules';
import { GamePickerPage } from '@/routes/games/GamePickerPage';
import { GameTierPage } from '@/routes/games/GameTierPage';
import { HomePage } from '@/routes/home/HomePage';
import {
  buildSecrethitlerPhaseStates,
  sendSecrethitlerSeatCommand,
} from '@/test-utils/secrethitlerState';
import { showNoticeToast } from '@/utils/alertPresets';

import { createPreviewRoomLink, createPreviewServices, previewAudio } from './offlineServices';
import type { PreviewGame, PreviewPage } from './previewGames';

const SecrethitlerRulesPage = createRulesGuideScreen(SECRETHITLER_RULES);

const states = new Map(buildSecrethitlerPhaseStates());
const vote = states.get('voting');
if (!vote) throw new Error('缺少投票场景');
const countdown = vote.livingSeats.reduce(
  (state, seat) =>
    sendSecrethitlerSeatCommand(state, seat, {
      type: 'secrethitler.government.castVote',
      actionId: secrethitlerActionId(state),
      vote: 'ja',
    }),
  vote,
);
const phaseOptions = Array.from(states.keys());
const ConfigScreen = defineSecrethitlerConfig(
  createGameConfigDefiner('secrethitler', gameConfigFrame(secrethitlerHome.mode)),
);
const room = {
  roomCode: '1234',
  roomId: 'preview-room',
  gameType: 'secrethitler',
  hostUserId: 'host',
  createdAt: new Date('2026-01-01T00:00:00Z'),
} as const;

function isPhase(value: string): value is SecrethitlerPhaseKind {
  return phaseOptions.some((phase) => phase === value);
}

function unsupported() {
  showNoticeToast('离线预览', '此入口尚未接入预览，不会连接真实服务。');
}

function buildState(phase: string) {
  if (phase !== 'countdown' && !isPhase(phase))
    throw new Error(`Unknown Secret Hitler preview phase: ${phase}`);
  const fixture = phase === 'countdown' ? countdown : states.get(phase);
  if (fixture === undefined) throw new Error(`Missing preview state: ${phase}`);
  const roster = { ...fixture.roster };
  for (let seat = 2; seat < fixture.config.numberOfPlayers; seat++) {
    roster[seat] = { seat, userId: viewerId(seat), profile: { displayName: `玩家 ${seat + 1}` } };
  }
  return { ...fixture, roster };
}

function PreviewRoutes({
  phase,
  viewerSeat,
}: {
  readonly phase: SecrethitlerPhaseKind | 'countdown';
  readonly viewerSeat: number;
}) {
  const navigate = useNavigate();
  const userId = viewerId(viewerSeat);
  const state = useMemo(() => buildState(phase), [phase]);
  const link = useMemo(
    () =>
      createPreviewRoomLink({
        initialState: state,
        identity: { room, userId },
        engine: secrethitlerEngine,
        codec: SECRETHITLER_STATE_CODEC,
        describe: ({ phase, livingSeats }) => ({
          stage: phase.kind,
          pending:
            phase.kind === 'voting'
              ? livingSeats.filter((seat) => phase.votes[seat] === undefined).map(String)
              : [],
          timer:
            'deadlineAt' in phase && phase.deadlineAt !== null
              ? { at: phase.deadlineAt, command: { type: 'secrethitler.phase.settleExpired' } }
              : undefined,
        }),
        project: (authorityState) => projectSecrethitlerStateForUser(authorityState, userId),
      }),
    [state, userId],
  );
  const snapshot = useRoomLinkSnapshot(link);
  return (
    <>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/games" element={<GamePickerPage />} />
        <Route path="/games/:tier" element={<GameTierPage />} />
        <Route
          path="/game/:gameType/config/:mode/:roomCode?"
          element={<ConfigRoute link={link} />}
        />
        <Route path="/game/secrethitler/guide/:roomCode?" element={<SecrethitlerRulesPage />} />
        <Route
          path="/room/:roomCode"
          element={
            <SecrethitlerRoomScreen
              room={room}
              entryReason={null}
              session={link}
              audio={previewAudio}
              review={secrethitlerReview}
              onOpenMusicSettings={unsupported}
              onOpenRoomSettings={() => void navigate('/game/secrethitler/config/edit/1234')}
              onOpenUserSettings={unsupported}
            />
          }
        />
        <Route path="*" element={<p>此页面尚未接入离线预览。</p>} />
      </Routes>
      <AssistantOverlay
        gameType="secrethitler"
        session={link}
        room={snapshot}
        assistant={secrethitlerAssistant}
      />
    </>
  );
}

function viewerId(seat: number): string {
  return seat === 0 ? 'host' : seat === 1 ? 'u1' : `preview-seat-${seat}`;
}

function AuthenticatedPreviewRoutes(props: {
  readonly phase: SecrethitlerPhaseKind | 'countdown';
  readonly viewerSeat: number;
}) {
  const { loading, error, user } = useAuthContext();
  if (loading) return <p>正在加载预览账号…</p>;
  if (error !== null || user === null) throw new Error(error ?? '预览账号未就绪');
  return <PreviewRoutes {...props} />;
}

function ConfigRoute({ link }: { readonly link: SecrethitlerRoomSession }) {
  const { gameType } = useParams();
  if (gameType !== 'secrethitler') return <p>该游戏尚未接入离线预览。</p>;
  return <ConfigScreen session={link} />;
}

const pagePaths: Record<PreviewPage, string> = {
  home: '/',
  config: '/game/secrethitler/config/create',
  room: '/room/1234',
};

/** Renders production pages against a fictional local account and room. */
function SecrethitlerPreviewScreen({
  phase,
  viewer,
  page,
}: {
  readonly phase: string;
  readonly viewer: string;
  readonly page: PreviewPage;
}) {
  if (phase !== 'countdown' && !isPhase(phase))
    throw new Error(`Unknown Secret Hitler preview phase: ${phase}`);
  const viewerSeat = Number(viewer);
  if (!Number.isInteger(viewerSeat) || viewerSeat < 0 || viewerSeat >= 8)
    throw new Error(`Unknown Secret Hitler preview viewer: ${viewer}`);
  const userId = viewerId(viewerSeat);
  const services = useMemo(() => createPreviewServices(userId), [userId]);
  const queryClient = useMemo(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    [],
  );
  return (
    <QueryClientProvider client={queryClient}>
      <ServiceProvider services={services}>
        <MemoryRouter initialEntries={[pagePaths[page]]}>
          <AuthProvider key={userId}>
            <div className="preview-content">
              <AuthenticatedPreviewRoutes phase={phase} viewerSeat={viewerSeat} />
            </div>
            <AlertHostSlot />
            <AppToaster />
          </AuthProvider>
        </MemoryRouter>
      </ServiceProvider>
    </QueryClientProvider>
  );
}

import { enginePreview } from './enginePreview';

const references = enginePreview(secrethitlerEngine, SECRETHITLER_STATE_CODEC, [], (state) => ({
  stage: state.phase.kind,
}));

/** Secret Hitler's real screens and deterministic scenarios for the shared preview host. */
export const secrethitlerPreview: PreviewGame = {
  id: 'secrethitler',
  buildState: (phase) =>
    phase.startsWith('ref-') ? references.buildState(phase) : buildState(phase),
  references: references.references,
  label: '秘密希特勒',
  phases: [
    ...phaseOptions.map((phase) => ({ id: phase, label: SECRETHITLER_PHASE_LABELS[phase] })),
    { id: 'countdown', label: '投票揭晓前' },
  ],
  viewers: (phase) => {
    if (phase.startsWith('ref-')) return references.viewers(phase);
    if (phase === 'countdown') phase = 'voting';
    if (!isPhase(phase)) throw new Error(`Unknown Secret Hitler preview phase: ${phase}`);
    const state = states.get(phase);
    if (state === undefined) throw new Error(`Missing preview state: ${phase}`);
    return Array.from({ length: state.config.numberOfPlayers }, (_, seat) => {
      const identity = state.identities[seat];
      const label = identity === undefined ? '身份未分配' : getSecrethitlerIdentityName(identity);
      return {
        id: String(seat),
        label: `${seat + 1}号${seat === 0 ? '（房主）' : ''} · ${label}`,
      };
    });
  },
  supportsPopulation: false,
  Screen: (props) =>
    props.phase.startsWith('ref-') ? (
      <references.Screen {...props} />
    ) : (
      <SecrethitlerPreviewScreen {...props} />
    ),
};
