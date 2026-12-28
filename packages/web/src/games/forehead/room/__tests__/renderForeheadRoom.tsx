/**
 * The real room page over an in-memory room: commands go through the real engine, and the page
 * receives only what the engine projects for its viewer.
 */

import {
  type ForeheadCommand,
  foreheadEngine,
  type ForeheadState,
} from '@game-judge/game-engine/games/forehead/public';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { toast as sonnerToast } from 'sonner';

import { AlertHostSlot } from '@/components/AlertHostSlot';
import { AppToaster } from '@/components/AppToaster';
import { AuthProvider, useAuthContext } from '@/contexts/AuthContext';
import { type ServiceContextValue, ServiceProvider } from '@/contexts/ServiceContext';
import { AccountInboxHost } from '@/features/account/AccountInboxHost';
import type { ForeheadRoomSession } from '@/games/forehead/model/ForeheadRoomSession';
import { viewForeheadAs } from '@/test-utils/foreheadState';

import {
  createPreviewRoomLink,
  createPreviewServices,
} from '../../../../../preview/offlineServices';
import { foreheadReview } from '../../review/foreheadReview';
import { ForeheadRoomScreen } from '../ForeheadRoomScreen';

type DecisionContext = Parameters<typeof foreheadEngine.decide>[2];

/** Another device's command enters as a system command named after its account. */
function actAs(context: DecisionContext): DecisionContext {
  if (context.actor.kind !== 'system') return context;
  const [userId = '', seat] = context.actor.effectId.split('#');
  return {
    ...context,
    actor: { kind: 'user', userId },
    controlledSeat: seat === undefined ? null : Number(seat),
  };
}

function ReadyRoom({ session, roomId }: { session: ForeheadRoomSession; roomId: string }) {
  const { user, loading } = useAuthContext();
  if (loading) return null;
  if (user === null) throw new Error('test user is missing');
  return (
    <ForeheadRoomScreen
      room={{
        roomCode: '1234',
        roomId,
        gameType: 'forehead',
        hostUserId: 'host',
        createdAt: new Date(0),
      }}
      entryReason={null}
      session={session}
      review={foreheadReview}
      onOpenMusicSettings={() => undefined}
      onOpenRoomSettings={() => undefined}
      onOpenUserSettings={() => undefined}
    />
  );
}

/** The preview signs everybody in as a guest; a registered account has a record. */
function createServices(viewer: string, isRegistered: boolean): ServiceContextValue {
  const services = createPreviewServices(viewer);
  const session = services.authService.getAuthSession();
  if (session?.initialUser == null) throw new Error('The preview has no signed-in account');
  const initialUser = { ...session.initialUser, is_anonymous: !isRegistered };
  const registered = { ...session, initialUser };
  return {
    ...services,
    authService: {
      ...services.authService,
      getAuthSession: () => registered,
      getCurrentUser: async () => ({ data: { user: initialUser } }),
    },
  };
}

export function renderForeheadRoom(
  initialState: ForeheadState,
  viewer: string,
  {
    roomId = 'room-1',
    isRegistered = false,
  }: { readonly roomId?: string; readonly isRegistered?: boolean } = {},
) {
  // sonner keeps its toasts in module state and replays the active ones to the next host.
  sonnerToast.dismiss();
  let authority = initialState;
  const link = createPreviewRoomLink({
    initialState,
    identity: {
      room: {
        roomCode: '1234',
        roomId,
        gameType: 'forehead',
        hostUserId: 'host',
      },
      userId: viewer,
    },
    engine: {
      normalize: foreheadEngine.normalize,
      decide: (state: ForeheadState, command: ForeheadCommand, context: DecisionContext) =>
        foreheadEngine.decide(state, command, actAs(context)),
      evolve: (state: ForeheadState, event: Parameters<typeof foreheadEngine.evolve>[1]) => {
        authority = foreheadEngine.evolve(state, event);
        return authority;
      },
    },
    project: (state) => viewForeheadAs(state, viewer),
  });
  const send = link.dispatch;
  const dispatch = vi.spyOn(link, 'dispatch');
  const subscribe = vi.spyOn(link, 'subscribe');
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <ServiceProvider services={createServices(viewer, isRegistered)}>
        <MemoryRouter>
          <AuthProvider>
            <ReadyRoom session={link} roomId={roomId} />
          </AuthProvider>
          <AlertHostSlot />
          <AppToaster />
          {isRegistered && <AccountInboxHost />}
        </MemoryRouter>
      </ServiceProvider>
    </QueryClientProvider>,
  );
  return {
    view,
    dispatch,
    /** Commands this page has sent, in order. */
    sent: () => dispatch.mock.calls.map(([command]) => command),
    /** Keeps this page's next command on its way until the returned function lets it arrive. */
    holdNext: () => {
      let arrive: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        arrive = resolve;
      });
      dispatch.mockImplementationOnce(async (...args) => {
        await held;
        return send(...args);
      });
      return () => act(async () => arrive());
    },
    /** Drops this page's connection: its last snapshot stays, no longer live. */
    drop: () => {
      vi.spyOn(link, 'getSnapshot').mockReturnValue({
        ...link.getSnapshot(),
        status: { kind: 'connecting', attempt: 1 },
      });
      act(() => {
        for (const [listener] of subscribe.mock.calls) listener();
      });
    },
    /** Brings a dropped connection back: the page gets the room as it stands now, in one snapshot. */
    reconnect: () => {
      vi.mocked(link.getSnapshot).mockRestore();
      act(() => {
        for (const [listener] of subscribe.mock.calls) listener();
      });
    },
    /** The authoritative state, which the page never sees. */
    authority: () => authority,
    /** Moves the authoritative state on as other devices would: `next` returns their command. */
    other: async (userId: string, command: ForeheadCommand, controlledSeat?: number) => {
      await act(async () => {
        const result = link.dispatchSystem(
          command,
          controlledSeat === undefined ? userId : `${userId}#${controlledSeat}`,
        );
        if (result.kind === 'rejected') throw new Error(`rejected: ${result.reason}`);
      });
    },
  };
}

export type RenderedForeheadRoom = ReturnType<typeof renderForeheadRoom>;
