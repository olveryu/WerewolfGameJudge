/**
 * Toolbox guidance matrix: every (phase × viewer) cell is held true against
 * createToolboxRoomShellModel for the viewer's projected view.
 */
import {
  DEFAULT_TOOLBOX_CONFIG,
  type ToolboxView,
} from '@game-judge/game-engine/games/toolbox/public';

import type { RoomViewerAudience } from '@/features/room/model/RoomViewer';
import { expectZoneHierarchy } from '@/test-utils/expectZoneHierarchy';
import { testKeyGroup } from '@/test-utils/keyGroup';

import { TOOLBOX_GUIDANCE_MATRIX } from '../toolboxGuidanceMatrix';
import { createToolboxCapabilities, createToolboxRoomShellModel } from '../toolboxRoomAdapter';

function viewFor(phase: ToolboxView['phase']['kind'], audience: RoomViewerAudience): ToolboxView {
  const viewerUserId = audience === 'host' ? 'host' : audience === 'seated' ? 'guest' : 'spectator';
  const isParticipant = audience !== 'spectator';
  const base = {
    gameType: 'toolbox' as const,
    roomCode: '1234',
    hostUserId: 'host',
    viewerUserId,
    isViewerMember: true,
    memberCount: 3,
    roster: [
      { userId: 'host', isSeated: true, profile: { displayName: '房主' } },
      { userId: 'guest', isSeated: true, profile: { displayName: '玩家' } },
      { userId: 'spectator', isSeated: false, profile: { displayName: '观众' } },
    ],
    config: DEFAULT_TOOLBOX_CONFIG,
    configVersion: 1,
    dice: {
      instanceId: 'toolbox:dice:1',
      cup: { targetCount: 5, stage: 'unrolled' as const, dice: [], nextDieId: 0, version: 0 },
    },
  };
  if (phase === 'preparing') {
    return {
      ...base,
      phase: { kind: 'preparing', seatedCount: 2, isViewerSeated: isParticipant },
    };
  }
  return {
    ...base,
    config: {
      tools: ['dice', 'identity'],
      identity: { identities: [{ name: '身份', description: '', count: 2 }], cardsPerPlayer: 1 },
    },
    phase: {
      kind: 'active',
      sessionId: 'session',
      participantCount: 2,
      identity: {
        config: { identities: [{ name: '身份', description: '', count: 2 }], cardsPerPlayer: 1 },
        remainingTotal: 0,
      },
      participation: isParticipant ? { kind: 'participant', hand: [0] } : { kind: 'spectator' },
    },
  };
}

function bottomMessage(view: ToolboxView): string | null {
  const capabilities = createToolboxCapabilities({
    view,
    configureGame: vi.fn(),
    canViewProfiles: { isAllowed: true, execute: vi.fn() },
    shareRoom: vi.fn(),
  });
  const model = createToolboxRoomShellModel({
    commands: testKeyGroup(),
    roomCode: '1234',
    capabilities,
    onBack: vi.fn<() => void>(),
    onTitlePress: vi.fn(),
    onTitleLongPress: vi.fn(),
    user: { id: view.viewerUserId, avatarUrl: null },
    gachaStatus: null,
    onUserActionPress: vi.fn(),
    connection: { status: { kind: 'live' }, pendingDurableCount: 0, onRetryNow: vi.fn() },
    share: {
      isVisible: false,
      roomCode: '1234',
      roomUrl: 'https://example.test/1234',
      open: vi.fn(),
      close: vi.fn(),
      copyLink: vi.fn(async () => undefined),
      shareImage: vi.fn(async () => undefined),
    },
    view,
    playerActions: [],
    profileSelection: null,
    onProfileClose: vi.fn(),
    buildHostManagement: () => ({ task: null, actions: [] }),
  });
  expectZoneHierarchy(model, model.phase);
  return model.playerActions.message;
}

describe('TOOLBOX_GUIDANCE_MATRIX', () => {
  const cells = Object.entries(TOOLBOX_GUIDANCE_MATRIX).flatMap(([phase, row]) =>
    Object.entries(row).map(([audience, cell]) => ({ phase, audience, cell })),
  );

  it.each(cells)('$phase × $audience matches the bottom panel', ({ phase, audience, cell }) => {
    if (phase !== 'preparing' && phase !== 'active') throw new Error(`unknown phase ${phase}`);
    if (audience !== 'host' && audience !== 'seated' && audience !== 'spectator') {
      throw new Error(`unknown audience ${audience}`);
    }
    const message = bottomMessage(viewFor(phase, audience));
    if (cell.kind === 'message') expect(message).not.toBeNull();
    else expect(message).toBeNull();
  });
});
