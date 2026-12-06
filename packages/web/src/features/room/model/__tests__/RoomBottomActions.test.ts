import { viewerFor } from '@/test-utils/roomViewer';
import { TESTIDS } from '@/testids';

import { COMMAND_IN_FLIGHT_REASON } from '../RoomAction';
import {
  buildEndedWaitingMessage,
  buildLobbyHostStartMessage,
  buildStepActorWaitingMessage,
  buildViewIdentityButton,
  resolveViewIdentityAction,
  VIEW_IDENTITY_LABEL,
} from '../RoomPlayerActions';

describe('buildLobbyHostStartMessage', () => {
  it('shows the hint to a seated non-host player in the lobby', () => {
    expect(
      buildLobbyHostStartMessage({ isLobby: true, viewer: viewerFor('seated', { seatedSeat: 2 }) }),
    ).toBe('等待房主开始游戏');
  });

  it('hides the hint from the host', () => {
    expect(buildLobbyHostStartMessage({ isLobby: true, viewer: viewerFor('host') })).toBeNull();
  });

  it('hides the hint from a lobby spectator without a seat', () => {
    expect(
      buildLobbyHostStartMessage({ isLobby: true, viewer: viewerFor('spectator') }),
    ).toBeNull();
  });

  it('shows the hint to a participant without a numbered seat', () => {
    expect(
      buildLobbyHostStartMessage({
        isLobby: true,
        viewer: { userId: 'player', isHost: false, seat: null, participation: 'seatless' },
      }),
    ).toBe('等待房主开始游戏');
  });

  it('hides the hint once the game has left the lobby', () => {
    expect(
      buildLobbyHostStartMessage({
        isLobby: false,
        viewer: viewerFor('seated', { seatedSeat: 2 }),
      }),
    ).toBeNull();
  });
});

describe('buildEndedWaitingMessage', () => {
  it('shows the hint to a seated non-host player once the game has ended', () => {
    expect(
      buildEndedWaitingMessage({ isEnded: true, viewer: viewerFor('seated', { seatedSeat: 3 }) }),
    ).toBe('等待房主操作');
  });

  it('hides the hint from the host, who holds the rematch actions', () => {
    expect(buildEndedWaitingMessage({ isEnded: true, viewer: viewerFor('host') })).toBeNull();
  });

  it('hides the hint from a spectator without a seat', () => {
    expect(buildEndedWaitingMessage({ isEnded: true, viewer: viewerFor('spectator') })).toBeNull();
  });

  it('shows the hint to a participant without a numbered seat', () => {
    expect(
      buildEndedWaitingMessage({
        isEnded: true,
        viewer: { userId: 'player', isHost: false, seat: null, participation: 'seatless' },
      }),
    ).toBe('等待房主操作');
  });

  it('hides the hint before the game has ended', () => {
    expect(
      buildEndedWaitingMessage({ isEnded: false, viewer: viewerFor('seated', { seatedSeat: 3 }) }),
    ).toBeNull();
  });
});

describe('buildStepActorWaitingMessage', () => {
  it('names the current step actor from the progress label', () => {
    expect(buildStepActorWaitingMessage({ current: 2, total: 5, label: '预言家' })).toBe(
      '正在等待 预言家 行动',
    );
  });

  it('is null when the phase has no step progress', () => {
    expect(buildStepActorWaitingMessage(null)).toBeNull();
  });

  it('is null when the step has no actor label', () => {
    expect(buildStepActorWaitingMessage({ current: 1, total: 3, label: '' })).toBeNull();
  });
});

describe('resolveViewIdentityAction / buildViewIdentityButton', () => {
  it('exposes the canonical identity label', () => {
    expect(VIEW_IDENTITY_LABEL).toBe('查看身份');
  });

  it('resolves to null when the audience predicate hides the action', () => {
    expect(
      resolveViewIdentityAction({ isVisible: false, label: '查看身份', onPress: () => {} }),
    ).toBeNull();
  });

  it('carries the game label and handler through unchanged', () => {
    const onPress = () => {};
    expect(resolveViewIdentityAction({ isVisible: true, label: '查看我的词', onPress })).toEqual({
      label: '查看我的词',
      onPress,
    });
  });

  it('renders an always-enabled button in the caller-chosen tier with the surface anchors', () => {
    const onPress = () => {};
    const action = resolveViewIdentityAction({ isVisible: true, label: '查看身份', onPress });
    if (action === null) throw new Error('expected a resolved action');
    expect(
      buildViewIdentityButton(action, {
        key: 'viewRole',
        audience: 'participant',
        testID: TESTIDS.roomViewIdentityButton,
        isSubmitting: false,
        standing: 'available',
        cellLabel: '查看身份',
        cellDetail: null,
      }),
    ).toEqual({
      key: 'viewRole',
      label: '查看身份',
      audience: 'participant',
      icon: 'eye-outline',
      category: 'player',
      standing: 'available',
      slot: expect.objectContaining({ kind: 'identity', label: '查看身份' }) as unknown,
      testID: TESTIDS.roomViewIdentityButton,
      // 先问再看: the question is declared, and the surface showing the action asks it.
      confirmation: { title: '查看身份？', confirmLabel: '查看' },
      state: { kind: 'ready', onPress },
    });
  });

  it('carries the extra consequence in the question and asks nothing for public content', () => {
    const onPress = () => {};
    const surface = {
      key: 'view',
      audience: 'anyone',
      isSubmitting: false,
      standing: 'available',
      cellLabel: '查看身份',
      cellDetail: null,
    } as const;
    expect(
      buildViewIdentityButton(
        { label: '查看负伤状态', prompt: '请在自己发言结束后再查看', onPress },
        surface,
      ).confirmation,
    ).toEqual({ title: '查看负伤状态？', body: '请在自己发言结束后再查看', confirmLabel: '查看' });
    const publicAction = resolveViewIdentityAction({
      isVisible: true,
      label: '查看题目',
      onPress,
      asksFirst: false,
    });
    if (publicAction === null) throw new Error('expected a resolved action');
    expect(buildViewIdentityButton(publicAction, surface).confirmation).toBeUndefined();
  });

  it('omits the testID key entirely when the surface has none', () => {
    const action = resolveViewIdentityAction({
      isVisible: true,
      label: '查看题目',
      onPress: () => {},
    });
    if (action === null) throw new Error('expected a resolved action');
    const button = buildViewIdentityButton(action, {
      key: 'view-identity',
      audience: 'anyone',
      isSubmitting: false,
      standing: 'available',
      cellLabel: '查看题目',
      cellDetail: null,
    });
    expect('testID' in button).toBe(false);
    expect(button.audience).toBe('anyone');
  });

  it('is disabled while a room command is in flight (the first view submits through the same lock)', () => {
    const action = resolveViewIdentityAction({
      isVisible: true,
      label: '查看身份',
      onPress: () => {},
    });
    if (action === null) throw new Error('expected a resolved action');
    const button = buildViewIdentityButton(action, {
      key: 'view-identity',
      audience: 'participant',
      isSubmitting: true,
      standing: 'available',
      cellLabel: '查看身份',
      cellDetail: null,
    });
    expect(button.state).toEqual({ kind: 'blocked', reason: COMMAND_IN_FLIGHT_REASON });
  });
});
