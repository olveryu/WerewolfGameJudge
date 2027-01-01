import {
  projectToolboxStateForUser,
  TOOLBOX_STATE_CODEC,
  type ToolboxConfig,
  toolboxEngine,
  type ToolboxPublicCommand,
  type ToolboxState,
} from '@game-judge/game-engine/games/toolbox/public';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useMemo } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';

import { AlertHostSlot } from '@/components/AlertHostSlot';
import { AppToaster } from '@/components/AppToaster';
import { createRulesGuideScreen } from '@/components/RulesGuidePage';
import { AuthProvider, useAuthContext } from '@/contexts/AuthContext';
import { ServiceProvider } from '@/contexts/ServiceContext';
import { userProfileOptions } from '@/features/account/queries/accountQueryOptions';
import { AssistantOverlay } from '@/features/assistant/components/AssistantOverlay';
import { useRoomLinkSnapshot } from '@/features/room/controllers/useRoomLinkSnapshot';
import { toolboxAssistant } from '@/games/toolbox/assistant';
import { ToolboxConfigScreen } from '@/games/toolbox/config/ToolboxConfigScreen';
import type { ToolboxRoomSession } from '@/games/toolbox/model/ToolboxRoomSession';
import { toolboxReview } from '@/games/toolbox/review/toolboxReview';
import { ToolboxRoomScreen } from '@/games/toolbox/room/ToolboxRoomScreen';
import { TOOLBOX_RULES } from '@/games/toolbox/rules';
import { GamePickerPage } from '@/routes/games/GamePickerPage';
import { GameTierPage } from '@/routes/games/GameTierPage';
import { HomePage } from '@/routes/home/HomePage';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import { createPreviewRoomLink, createPreviewServices } from './offlineServices';
import type { PreviewGame, PreviewPage, PreviewPopulation } from './previewGames';
import { roomObservation } from './roomObservation';
import { roomReference, roomReferences } from './roomReferences';

export const toolboxPreviewRoom = {
  roomCode: '1234',
  roomId: 'preview-room',
  gameType: 'toolbox',
  hostUserId: 'host',
  createdAt: new Date('2026-01-01T00:00:00Z'),
} as const;

const ToolboxGuidePage = createRulesGuideScreen(TOOLBOX_RULES);

const phaseOptions = [
  { id: 'preparing', label: '准备中' },
  { id: 'active', label: '使用中' },
  { id: 'revealed', label: '已掀开骰盅' },
  { id: 'drawn', label: '已抽身份' },
] as const;
type ToolboxPreviewPhase = (typeof phaseOptions)[number]['id'];

const viewerOptions = [
  { id: 'host', label: '房主（已入座）' },
  { id: 'u1', label: '玩家（已入座）' },
  { id: 'spectator', label: '观众（开始后进入）' },
] as const;
type ToolboxPreviewViewer = (typeof viewerOptions)[number]['id'];

function isPhase(value: string): value is ToolboxPreviewPhase {
  return phaseOptions.some((option) => option.id === value);
}

function isViewer(value: string): value is ToolboxPreviewViewer {
  return viewerOptions.some((option) => option.id === value);
}

function unsupported() {
  showNoticeToast('离线预览', '此入口尚未接入预览，不会连接真实服务。');
}

function createScenarioConfig(participantCount: number): ToolboxConfig {
  return {
    tools: ['dice', 'identity'],
    identity: {
      identities: [
        { name: '侦探', description: '观察并寻找线索', count: 1 },
        { name: '旅人', description: '', count: Math.max(3, participantCount) },
      ],
      cardsPerPlayer: 1,
    },
  };
}

function applyCommand(state: ToolboxState, userId: string, command: ToolboxPublicCommand) {
  const commandId = `preview-scenario-${userId}-${command.type}-${'cupVersion' in command ? command.cupVersion : 0}`;
  const decision = toolboxEngine.decide(state, command, {
    actor: { kind: 'user', userId },
    controlledSeat: null,
    nowMs: 0,
    commandId,
    randomSeed: commandId,
  });
  if (decision.kind === 'reject')
    throw new Error(`Toolbox preview scenario rejected ${command.type}: ${decision.reason}`);
  return decision.events.reduce((current, event) => toolboxEngine.evolve(current, event), state);
}

function revealOwnDice(state: ToolboxState, userId: string): ToolboxState {
  const readDice = (current: ToolboxState) => {
    const { dice } = projectToolboxStateForUser(current, userId);
    if (dice === null) throw new Error(`Toolbox preview viewer ${userId} has no dice cup`);
    return dice;
  };
  const dice = readDice(state);
  const rolled = applyCommand(state, userId, {
    type: 'toolbox.dice.roll',
    instanceId: dice.instanceId,
    cupVersion: dice.cup.version,
  });
  const rolledDice = readDice(rolled);
  return applyCommand(rolled, userId, {
    type: 'toolbox.dice.reveal',
    instanceId: rolledDice.instanceId,
    cupVersion: rolledDice.cup.version,
  });
}

/** Builds each scenario through the real engine, so previews never show impossible states. */
export function buildScenario(
  phase: ToolboxPreviewPhase,
  viewer: ToolboxPreviewViewer,
  population: PreviewPopulation,
): ToolboxState {
  const others = Array.from(
    { length: population.otherPlayers },
    (_, index) => `preview-member-${index + 1}`,
  );
  const seatedUsers = ['host', 'u1', ...others.slice(0, population.seatedOthers)];
  let state = toolboxEngine.createInitialState(
    { config: createScenarioConfig(seatedUsers.length), hostProfile: { displayName: '房主' } },
    {
      roomCode: toolboxPreviewRoom.roomCode,
      hostUserId: toolboxPreviewRoom.hostUserId,
      nowMs: 0,
      commandId: 'preview-create',
    },
  );
  const lateMembers = phase === 'preparing' ? [] : ['spectator'];
  const earlyMembers = phase === 'preparing' ? ['u1', 'spectator', ...others] : ['u1', ...others];
  const join = (userId: string): ToolboxPublicCommand => ({
    type: 'toolbox.member.join',
    profile: {
      displayName:
        userId === 'host'
          ? '房主'
          : userId === 'u1'
            ? '小明'
            : userId === 'spectator'
              ? '预览玩家'
              : `玩家 ${others.indexOf(userId) + 1}`,
    },
  });
  state = applyCommand(state, 'host', join('host'));
  for (const userId of earlyMembers) state = applyCommand(state, userId, join(userId));
  for (const userId of earlyMembers.filter((member) => !seatedUsers.includes(member)))
    state = applyCommand(state, userId, { type: 'toolbox.seat.release' });
  if (phase === 'preparing') return state;
  state = applyCommand(state, 'host', {
    type: 'toolbox.session.begin',
    configVersion: state.configVersion,
  });
  for (const userId of lateMembers) state = applyCommand(state, userId, join(userId));
  const actingUser = viewer === 'spectator' ? 'u1' : viewer;
  if (phase === 'revealed') return revealOwnDice(state, actingUser);
  return state;
}

function buildState(phase: string, population: PreviewPopulation) {
  if (phase === 'ref-identity')
    return TOOLBOX_STATE_CODEC.parse(roomReference('toolbox', phase).state);
  if (!isPhase(phase)) throw new Error(`Unknown toolbox preview phase: ${phase}`);
  const state = buildScenario(phase, 'host', population);
  return phase === 'revealed' ? revealOwnDice(state, 'u1') : state;
}

function PreviewRoutes({ link }: { readonly link: ToolboxRoomSession }) {
  const navigate = useNavigate();
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/games" element={<GamePickerPage />} />
      <Route path="/games/:tier" element={<GameTierPage />} />
      <Route path="/game/:gameType/config/:mode/:roomCode?" element={<ConfigRoute link={link} />} />
      <Route path="/game/toolbox/guide/:roomCode?" element={<ToolboxGuidePage />} />
      <Route
        path="/room/:roomCode"
        element={
          <ToolboxRoomScreen
            room={toolboxPreviewRoom}
            entryReason={null}
            session={link}
            review={toolboxReview}
            onOpenMusicSettings={unsupported}
            onOpenRoomSettings={() => void navigate('/game/toolbox/config/edit/1234')}
            onOpenUserSettings={unsupported}
          />
        }
      />
      <Route path="*" element={<p>此页面尚未接入离线预览。</p>} />
    </Routes>
  );
}

function ConfigRoute({ link }: { readonly link: ToolboxRoomSession }) {
  const { gameType } = useParams();
  if (gameType !== 'toolbox') return <p>该游戏尚未接入离线预览。</p>;
  return <ToolboxConfigScreen session={link} />;
}

function AuthenticatedPreviewRoutes({
  link,
  recipe,
}: {
  readonly link: ToolboxRoomSession;
  recipe: string;
}) {
  const { loading, error, user } = useAuthContext();
  const location = useLocation();
  const snapshot = useRoomLinkSnapshot(link);
  if (loading) return <p>正在加载预览账号…</p>;
  if (error !== null || user === null) throw new Error(error ?? '预览账号未就绪');
  if (snapshot.phase !== 'ready') throw new Error('工具箱预览未就绪');
  return (
    <>
      <output
        hidden
        data-testid={TESTIDS.playgroundProjection}
        data-preview-projection={JSON.stringify({
          ...roomObservation(snapshot.room.state, user.id),
          recipe,
          route: location.pathname,
        })}
      />
      <PreviewRoutes link={link} />
      <AssistantOverlay
        gameType="toolbox"
        session={link}
        room={snapshot}
        assistant={toolboxAssistant}
      />
    </>
  );
}

const pagePaths: Record<PreviewPage, string> = {
  home: '/',
  config: '/game/toolbox/config/create',
  room: '/room/1234',
};

/** Renders the real toolbox pages against an in-memory room driven by the real engine. */
function ToolboxPreviewScreen({
  phase,
  viewer,
  page,
  population,
}: {
  readonly phase: string;
  readonly viewer: string;
  readonly page: PreviewPage;
  readonly population: PreviewPopulation;
}) {
  if (phase !== 'ref-identity' && !isPhase(phase))
    throw new Error(`Unknown toolbox preview phase: ${phase}`);
  if (!isViewer(viewer)) throw new Error(`Unknown toolbox preview viewer: ${viewer}`);
  const services = useMemo(() => createPreviewServices(viewer), [viewer]);
  const queryClient = useMemo(() => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    const ids = [
      'host',
      'u1',
      'spectator',
      ...Array.from(
        { length: population.otherPlayers },
        (_, index) => `preview-member-${index + 1}`,
      ),
    ];
    for (const [index, id] of ids.entries()) {
      client.setQueryData(userProfileOptions(id).queryKey, {
        displayName:
          id === 'host'
            ? '房主'
            : id === 'u1'
              ? '小明'
              : id === 'spectator'
                ? '预览玩家'
                : `玩家 ${index - 2}`,
        level: 0,
        title: '预览',
        xp: 0,
        gamesPlayed: 0,
        unlockedItemCount: 0,
      });
    }
    return client;
  }, [population.otherPlayers]);
  const link = useMemo(
    () =>
      createPreviewRoomLink({
        initialState: buildState(phase, population),
        identity: { room: toolboxPreviewRoom, userId: viewer },
        engine: toolboxEngine,
        codec: TOOLBOX_STATE_CODEC,
        describe: (state) => ({ stage: `${state.phase.kind}:${state.sessionSequence}` }),
        project: (state) => projectToolboxStateForUser(state, viewer),
      }),
    [phase, viewer, population],
  );
  return (
    <QueryClientProvider client={queryClient}>
      <ServiceProvider services={services}>
        <MemoryRouter initialEntries={[pagePaths[page]]}>
          <AuthProvider key={viewer}>
            <div className="preview-content">
              <AuthenticatedPreviewRoutes link={link} recipe={phase} />
            </div>
            <AlertHostSlot />
            <AppToaster />
          </AuthProvider>
        </MemoryRouter>
      </ServiceProvider>
    </QueryClientProvider>
  );
}

/** 聚会工具's real screens and engine-built scenarios for the shared preview host. */
export const toolboxPreview: PreviewGame = {
  id: 'toolbox',
  buildState,
  label: '聚会工具',
  phases: phaseOptions,
  references: roomReferences('toolbox'),
  viewers: (phase) => {
    if (phase === 'ref-identity') return [viewerOptions[0]];
    if (!isPhase(phase)) throw new Error(`Unknown toolbox preview phase: ${phase}`);
    return phase === 'preparing'
      ? viewerOptions.map((option) =>
          option.id === 'spectator' ? { id: option.id, label: '房间成员（未入座）' } : option,
        )
      : viewerOptions;
  },
  supportsPopulation: true,
  Screen: ToolboxPreviewScreen,
};
