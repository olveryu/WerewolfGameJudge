/**
 * Ownership contract of the shell factory: host management exists only
 * for the host, and every bottom button's declared audience is checked
 * against the viewer (docs/room-shell-contract.md "Action Ownership").
 */
import { testKeyGroup } from '@/test-utils/keyGroup';
import { viewerFor } from '@/test-utils/roomViewer';

import { createRoomShellModel, type RoomShellModelInput } from '../createRoomShellModel';
import { hostActionTask, hostMovesTask } from '../hostManagementActions';
import type { RoomHostAction, RoomPlayerAction, RoomPlayerActionGroup } from '../RoomAction';
import type { RoomCapabilities } from '../RoomCapabilities';
import type { RoomHostManagementModel } from '../RoomHostManagement';
import type { RoomPlayerActionModel } from '../RoomPlayerActions';
import type { RoomViewer } from '../RoomViewer';

const deniedCapabilities: RoomCapabilities = {
  canTakeSeat: { isAllowed: false, reason: null },
  canMoveSeat: { isAllowed: false, reason: null },
  canLeaveSeat: { isAllowed: false, reason: null },
  canKickSeat: { isAllowed: false, reason: null },
  canClearSeats: { isAllowed: false, reason: null },
  canFillBots: { isAllowed: false, reason: null },
  canConfigureGame: { isAllowed: false, reason: null },
  canViewProfiles: { isAllowed: false, reason: null },
  canTakeOverBots: { isAllowed: false, reason: null },
  canShareRoom: { isAllowed: false, reason: null },
  shouldConfirmExit: false,
};

const EMPTY_STACK: RoomPlayerActionModel = {
  message: null,
  progress: null,
  actions: [],
  group: null,
};

function button(key: string, audience: RoomPlayerAction['audience']): RoomPlayerAction {
  return {
    key,
    label: key,
    audience,
    category: 'player',
    standing: 'available',
    press: { kind: 'open', onPress: vi.fn() },
  };
}

function playerActions(...actions: RoomPlayerAction[]): RoomPlayerActionModel {
  return { ...EMPTY_STACK, actions };
}

function playerGroup(
  audience: RoomPlayerActionGroup['audience'],
  actions: readonly RoomPlayerAction[] = [],
): RoomPlayerActionGroup {
  return {
    key: 'night',
    label: '夜间行动',
    audience,
    isPending: false,
    actions,
  };
}

function input(
  viewer: RoomViewer,
  overrides: Partial<RoomShellModelInput> = {},
): RoomShellModelInput {
  return {
    roomCode: '1234',
    gameType: 'werewolf',
    viewer,
    phase: 'lobby',
    step: null,
    isAudioPlaying: false,
    capabilities: deniedCapabilities,
    onBack: vi.fn<() => void>(),
    onTitlePress: vi.fn(),
    onTitleLongPress: vi.fn(),
    user: { id: viewer.userId, avatarUrl: null },
    gachaStatus: null,
    onUserActionPress: vi.fn(),
    connection: {
      status: { kind: 'live' },
      pendingDurableCount: 0,
      onRetryNow: vi.fn(),
    },
    seatSource: {
      count: 0,
      revision: 0,
      getSeat: () => {
        throw new Error('no seats in the ownership stub');
      },
    },
    seatsVisuallyDisabled: false,
    commands: testKeyGroup(),
    onSeatPress: vi.fn(),
    onBotSeatLongPress: null,
    seatConfirmation: null,
    profile: null,
    share: {
      isVisible: false,
      roomCode: '1234',
      roomUrl: 'https://example.test/1234',
      open: vi.fn(),
      close: vi.fn(),
      copyLink: vi.fn(async () => undefined),
      shareImage: vi.fn(async () => undefined),
    },
    playerActions: EMPTY_STACK,
    buildHostManagement: () => ({ task: null, actions: [] }),
    controlledSeat: null,
    ...overrides,
  };
}

describe('createRoomShellModel ownership', () => {
  describe('host management', () => {
    it('builds the host surface only for the host and never calls the builder otherwise', () => {
      const hostModel: RoomHostManagementModel = { task: null, actions: [] };
      const buildHostManagement = vi.fn(() => hostModel);

      const host = createRoomShellModel(input(viewerFor('host'), { buildHostManagement }));
      expect(host.hostManagement).toBe(hostModel);
      expect(buildHostManagement).toHaveBeenCalledTimes(1);

      const seated = createRoomShellModel(input(viewerFor('seated'), { buildHostManagement }));
      const spectator = createRoomShellModel(
        input(viewerFor('spectator'), { buildHostManagement }),
      );
      expect(seated.hostManagement).toBeNull();
      expect(spectator.hostManagement).toBeNull();
      expect(buildHostManagement).toHaveBeenCalledTimes(1);
    });

    it('lets a host phase with nothing to manage return null', () => {
      const model = createRoomShellModel(
        input(viewerFor('host'), { buildHostManagement: () => null }),
      );
      expect(model.hostManagement).toBeNull();
    });

    it('exposes the viewer on the model', () => {
      const viewer = viewerFor('seated');
      expect(createRoomShellModel(input(viewer)).viewer).toBe(viewer);
    });
  });

  describe('player action audiences', () => {
    it('accepts participant buttons for a seated viewer and anyone buttons for everyone', () => {
      for (const viewer of [viewerFor('host'), viewerFor('seated')]) {
        expect(() =>
          createRoomShellModel(
            input(viewer, { playerActions: playerActions(button('view', 'participant')) }),
          ),
        ).not.toThrow();
      }
      for (const viewer of [viewerFor('host'), viewerFor('seated'), viewerFor('spectator')]) {
        expect(() =>
          createRoomShellModel(
            input(viewer, { playerActions: playerActions(button('review', 'anyone')) }),
          ),
        ).not.toThrow();
      }
    });

    it('rejects a participant button for a spectator without an effective seat', () => {
      expect(() =>
        createRoomShellModel(
          input(viewerFor('spectator'), {
            playerActions: playerActions(button('view', 'participant')),
          }),
        ),
      ).toThrow('Player action "view" is a participant action but the viewer is not a participant');
    });

    it('accepts participant actions for a viewer explicitly participating without a seat', () => {
      const viewer: RoomViewer = {
        userId: 'player',
        isHost: false,
        seat: null,
        participation: 'seatless',
      };
      expect(() =>
        createRoomShellModel(
          input(viewer, {
            playerActions: {
              ...playerActions(button('draw', 'participant')),
              group: playerGroup('participant', [button('roll', 'participant')]),
            },
          }),
        ),
      ).not.toThrow();
    });

    it('validates group visibility and every grouped action against the viewer', () => {
      expect(() =>
        createRoomShellModel(
          input(viewerFor('spectator'), {
            playerActions: { ...EMPTY_STACK, group: playerGroup('participant') },
          }),
        ),
      ).toThrow(
        'Player action group "night" is a participant action but the viewer is not a participant',
      );
      expect(() =>
        createRoomShellModel(
          input(viewerFor('spectator'), {
            playerActions: {
              ...EMPTY_STACK,
              group: playerGroup('anyone', [button('night-action', 'participant')]),
            },
          }),
        ),
      ).toThrow(
        'Player action "night-action" is a participant action but the viewer is not a participant',
      );
    });

    it('accepts a participant button for an unseated host acting as a taken-over bot seat', () => {
      const unseatedHost: RoomViewer = { userId: 'host', isHost: true, seat: null };
      expect(() =>
        createRoomShellModel(
          input(unseatedHost, {
            playerActions: playerActions(button('view', 'participant')),
            controlledSeat: { seat: 3, displayName: 'Bot 4', onRelease: vi.fn() },
          }),
        ),
      ).not.toThrow();
      expect(() =>
        createRoomShellModel(
          input(unseatedHost, { playerActions: playerActions(button('view', 'participant')) }),
        ),
      ).toThrow('Player action "view" is a participant action but the viewer is not a participant');
    });

    it('validates the host task references at assembly for the host', () => {
      const model: RoomHostManagementModel = {
        task: hostActionTask('missing'),
        actions: [],
      };
      expect(() =>
        createRoomShellModel(input(viewerFor('host'), { buildHostManagement: () => model })),
      ).toThrow('Host task references an action missing from the sheet');
      expect(() =>
        createRoomShellModel(input(viewerFor('seated'), { buildHostManagement: () => model })),
      ).not.toThrow();
    });

    it('rejects a player action that repeats an action of the host task card', () => {
      const sheetAction = (key: string): RoomHostAction => ({
        key,
        label: key,
        icon: 'document-text-outline',
        category: 'resource',
        press: { kind: 'open', onPress: vi.fn() },
      });
      const model: RoomHostManagementModel = {
        task: hostMovesTask([
          { actionKey: 'review', standing: 'awaited' },
          { actionKey: 'next-round', standing: 'available' },
        ]),
        actions: [sheetAction('review'), sheetAction('next-round')],
      };
      const playerActionsModel = playerActions(button('review', 'anyone'));
      expect(() =>
        createRoomShellModel(
          input(viewerFor('host'), {
            playerActions: playerActionsModel,
            buildHostManagement: () => model,
          }),
        ),
      ).toThrow('Player action "review" duplicates the host task card');
      expect(() =>
        createRoomShellModel(
          input(viewerFor('seated'), {
            playerActions: playerActionsModel,
            buildHostManagement: () => model,
          }),
        ),
      ).not.toThrow();
    });
  });
});
