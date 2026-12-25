import type {
  CommittedCommandOutcome,
  RoomCommandResult,
} from '@game-judge/game-engine/platform/protocol/commandResult';
import {
  type BaseGameState,
  createRoomSnapshot,
} from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import type { ServiceContextValue } from '@/contexts/ServiceContext';
import type { SecrethitlerAudioRuntime } from '@/games/secrethitler/audio/secrethitlerAudioRuntime';
import type { AuthUser } from '@/platform/auth/AuthSession';
import { createInboxWakeSignal } from '@/platform/inbox/inboxWake';
import { createHeldCommandsStore } from '@/platform/realtime/heldCommands';
import type { LinkSnapshot, RoomIdentity, RoomLink } from '@/platform/realtime/types';
import type { IAuthService } from '@/services/types/IAuthService';

import { connectSession, createSession, type SceneStatus, type Session } from './session';

const unavailable = async (): Promise<never> => {
  throw new Error('此操作不支持离线预览');
};

/** Provides a fictional identity without reading or writing a real account. */
export function createPreviewServices(userId: string, member = false): ServiceContextValue {
  const user: AuthUser = {
    id: userId,
    email: member ? 'player@example.invalid' : null,
    is_anonymous: !member,
    has_wechat: false,
    user_metadata: {
      display_name: userId === 'host' ? '房主' : userId === 'u1' ? '小明' : '预览玩家',
      avatar_url: null,
      custom_avatar_url: null,
      avatar_frame: null,
      seat_flair: null,
      name_style: null,
      equipped_effect: null,
      seat_animation: null,
    },
  };
  const authSession = { userId, initialUser: user };
  const authService: IAuthService = {
    getAuthSession: () => authSession,
    subscribeAuth: () => () => undefined,
    waitForInit: async () => undefined,
    needsWechatLogin: false,
    ensureAuthenticated: async () => userId,
    isConfigured: () => true,
    getCurrentUserId: () => userId,
    getCurrentUser: async () => ({ data: { user } }),
    signInAnonymously: unavailable,
    signUpWithEmail: unavailable,
    signInWithEmail: unavailable,
    updateProfile: unavailable,
    signOut: unavailable,
    changePassword: unavailable,
    forgotPassword: unavailable,
    resetPassword: unavailable,
    initAuth: async () => userId,
    onAuthExpired: () => () => undefined,
  };
  return {
    authService,
    roomDirectory: { createRoom: unavailable, getRoom: unavailable },
    roomCreator: { createRoom: unavailable },
    loadRoomLinks: unavailable,
    releaseRoomLinksOutside: () => undefined,
    loadAudioService: unavailable,
    avatarUploadService: { uploadAvatar: unavailable },
    inboxWakes: createInboxWakeSignal(),
    heldRoomCommands: createHeldCommandsStore(),
  };
}

export interface PreviewCommandContext {
  readonly actor:
    | { readonly kind: 'user'; readonly userId: string }
    | { readonly kind: 'system'; readonly effectId: string };
  readonly controlledSeat: number | null;
  readonly nowMs: number;
  readonly commandId: string;
  readonly randomSeed: string;
}

type PreviewDecision<TEvent> =
  | {
      readonly kind: 'commit';
      readonly events: readonly TEvent[];
      readonly outcome: CommittedCommandOutcome;
    }
  | { readonly kind: 'reject'; readonly reason: string };

/** The subset of a game engine definition the offline room needs. */
export interface PreviewEngine<TState, TCommand, TEvent> {
  decide(state: TState, command: TCommand, context: PreviewCommandContext): PreviewDecision<TEvent>;
  evolve(state: TState, event: TEvent): TState;
  normalize(state: TState): TState;
}

interface PreviewRoomLinkInput<
  TState extends BaseGameState<string>,
  TView extends BaseGameState<string>,
  TCommand,
  TEvent,
> {
  readonly initialState: TState;
  readonly identity: RoomIdentity<TView['gameType']>;
  readonly engine: PreviewEngine<TState, TCommand, TEvent>;
  /** Projects the authoritative state for the preview viewer, as the room server does. */
  readonly project: (state: TState) => TView;
  readonly codec?: { parse(value: unknown): TState };
  readonly describe?: (state: TState) => SceneStatus;
}

/** Keeps all room commands in memory and applies the same engine decisions as a real room. */
export function createPreviewRoomLink<
  TState extends BaseGameState<string>,
  TView extends BaseGameState<string>,
  TCommand extends { readonly type: string },
  TEvent,
>({
  initialState,
  identity,
  engine,
  project,
  codec,
  describe,
}: PreviewRoomLinkInput<TState, TView, TCommand, TEvent>): RoomLink<TView, TCommand> & {
  readonly dispatchSystem: (command: TCommand, commandId: string) => RoomCommandResult<TView>;
} {
  const deadline = describe?.(initialState).timer?.at;
  const local = createSession(
    initialState,
    engine,
    describe ?? (() => ({ stage: 'room' })),
    'fixture',
    deadline === undefined ? 1_000_000 : Math.max(0, deadline - 1000),
  );
  const session = connectSession(() => local);
  return projectedLink<TView, TCommand>(session, identity, (raw) => {
    if (codec) return project(codec.parse(raw));
    if (session !== local) throw new Error('此预览缺少状态解码器');
    return project(local.read().state);
  });
}

/** Cache a viewer's decoded snapshot for React's external-store contract. */
export function projectedLink<TView extends BaseGameState<string>, TCommand extends object>(
  session: Session,
  identity: RoomIdentity<TView['gameType']>,
  project: (raw: unknown) => TView,
) {
  const read = () => {
    const { state, revision, lastCommand } = session.read();
    return {
      phase: 'ready',
      epoch: 1,
      identity,
      status: { kind: 'live' },
      room: createRoomSnapshot(project(state), revision),
      lastCommand,
      pendingDurableCount: 0,
    } satisfies LinkSnapshot<TView>;
  };
  let snapshot = read();
  const generation = session.read().generation;
  const managed = window.parent !== window;
  const active = () =>
    !managed ||
    (generation === session.read().generation &&
      window.frameElement?.matches(':not([hidden])') === true);
  const getSnapshot = () => {
    if (snapshot.room.revision !== session.read().revision) snapshot = read();
    return snapshot;
  };
  const apply = (
    command: TCommand,
    actor: PreviewCommandContext['actor'],
    controlledSeat: number | null,
  ): RoomCommandResult<TView> => {
    if (!active()) throw new Error('非活动或已过期的预览不能提交');
    const result = session.dispatch(command, actor, controlledSeat);
    return result.kind === 'committed' ? { ...result, snapshot: getSnapshot().room } : result;
  };
  return {
    getSnapshot,
    subscribe: (listener: () => void) => {
      const refresh = () => {
        if (active()) listener();
      };
      const unsubscribe = session.subscribe(refresh);
      window.addEventListener('preview-activate', refresh);
      window.addEventListener('pagehide', unsubscribe, { once: true });
      return () => {
        window.removeEventListener('pagehide', unsubscribe);
        window.removeEventListener('preview-activate', refresh);
        unsubscribe();
      };
    },
    connect: async () => undefined,
    retryNow: () => undefined,
    close: () => undefined,
    dispatch: async (command: TCommand, options: { controlledSeat: number | null }) =>
      apply(command, { kind: 'user', userId: identity.userId }, options.controlledSeat),
    dispatchSystem: (command: TCommand, commandId: string) =>
      apply(command, { kind: 'system', effectId: commandId }, null),
  };
}

/** Preview audio never plays media or contacts an external service. */
export const previewAudio: SecrethitlerAudioRuntime = {
  prepareBgm: () => () => undefined,
  clearPreloaded: () => undefined,
  playEffect: async () => undefined,
  preload: () => undefined,
  stopNarration: () => undefined,
  stopBgm: () => undefined,
  startBgm: () => undefined,
  isBgmPlaying: () => false,
  subscribeBgm: () => () => undefined,
  setBgmVolume: () => undefined,
  setGameAudioVolume: () => undefined,
};
