import {
  AVALON_STATE_CODEC,
  type AvalonPublicCommand,
  type AvalonView,
  projectAvalonStateForUser,
} from '@game-judge/game-engine/games/avalon/public';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { render, screen } from '@testing-library/react';

import { avalonHome } from '@/games/avalon/home';
import { avalonGameNavigation } from '@/games/avalon/navigation/avalonGameNavigation';
import { avalonReview } from '@/games/avalon/review/avalonReview';
import { defineClientGameModule } from '@/games/model/defineClientGameModule';
import { roomViewDecoder } from '@/platform/realtime/RoomLink';
import type { RoomLinkFactory } from '@/platform/realtime/RoomLinkFactory';
import type { RoomLink } from '@/platform/realtime/types';
import { AudioService } from '@/services/infra/AudioService';
import { createFakeRoomLink, idleLinkSnapshot } from '@/test-utils/linkSnapshot';

describe('defineClientGameModule', () => {
  it('binds a game-owned config flow page, not the schema page, to the module session', () => {
    let createdLink: object | null = null;
    let receivedSession: object | null = null;
    const roomLinks: RoomLinkFactory = {
      create: <TState extends BaseGameState<string>, TCommand extends object>() => {
        const link = createFakeRoomLink<TState, TCommand>(idleLinkSnapshot<TState>());
        createdLink = link;
        return link;
      },
      releaseOutside: vi.fn(),
    };
    function CustomConfigFlow({
      session,
    }: {
      readonly session: RoomLink<AvalonView, AvalonPublicCommand>;
    }) {
      receivedSession = session;
      return <p>custom flow</p>;
    }

    const createModule = defineClientGameModule<'avalon', AvalonView, AvalonPublicCommand>({
      gameType: 'avalon',
      home: avalonHome.mode,
      stateCodec: roomViewDecoder(AVALON_STATE_CODEC, projectAvalonStateForUser),
      navigation: avalonGameNavigation,
      RoomScreen: () => null,
      config: () => CustomConfigFlow,
      GuideScreen: () => null,
      review: avalonReview,
      isUserSeated: () => false,
      canSwitchAccount: () => true,
    });
    const module = createModule({ roomLinks, audioService: new AudioService() });
    const capability = module.navigation.config;
    render(<capability.Screen />);

    expect(screen.getByText('custom flow')).toBeInTheDocument();
    expect(receivedSession).not.toBeNull();
    expect(receivedSession).toBe(createdLink);
  });
});
