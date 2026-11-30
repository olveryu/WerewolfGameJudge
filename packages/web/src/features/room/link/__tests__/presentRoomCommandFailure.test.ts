import { PLATFORM_ROOM_REASONS } from '@game-judge/game-engine/platform/protocol/reasons';

import { presentRoomCommandFailure } from '@/features/room/link/presentRoomCommandFailure';
import {
  classifyRoomCommandFailure,
  PLATFORM_REASON_TONE,
  type RoomCommandFailureTone,
} from '@/features/room/link/roomCommandFailureTone';
import { LEAVE_GONE_ROOM_ACTION } from '@/features/room/navigation/roomFlowNavigation';
import type { DispatchOutcome } from '@/platform/realtime/types';
import {
  domainRejectedRoomCommand,
  rejectedRoomCommand,
  successfulRoomCommand,
  testRoomState,
  undeliveredRoomCommand,
} from '@/test-utils/roomCommand';
import { showActionAlert, showErrorToast, showNoticeToast } from '@/utils/alertPresets';

vi.mock('@/utils/alertPresets', () => ({
  showActionAlert: vi.fn(),
  showErrorToast: vi.fn(),
  showNoticeToast: vi.fn(),
}));

const state = testRoomState('werewolf');
type Outcome = DispatchOutcome<typeof state>;

/** The reviewed classification of every platform reason (PR #536 table). */
const EXPECTED_PLATFORM_TONE: Record<string, RoomCommandFailureTone> = {
  not_authenticated: 'error',
  no_state: 'roomGone',
  invalid_seat: 'notice',
  seat_taken: 'notice',
  game_in_progress: 'notice',
  review_identity_mismatch: 'notice',
  review_not_eligible: 'notice',
  not_seated: 'notice',
  not_host: 'notice',
  seat_empty: 'notice',
  user_actor_required: 'error',
  system_actor_required: 'error',
  controlled_seat_not_allowed: 'notice',
  controlled_seat_not_bot: 'notice',
  command_id_conflict: 'error',
  room_initialization_conflict: 'error',
  room_effects_pending: 'error',
  room_instance_mismatch: 'error',
};

describe('classifyRoomCommandFailure', () => {
  it('classifies every platform reason, as reviewed', () => {
    expect(Object.keys(PLATFORM_REASON_TONE).sort()).toEqual([...PLATFORM_ROOM_REASONS].sort());
    expect(PLATFORM_REASON_TONE).toEqual(EXPECTED_PLATFORM_TONE);
  });

  it.each(PLATFORM_ROOM_REASONS)(
    'platform reason %s keeps its tone on both decision paths',
    (reason) => {
      const tone = EXPECTED_PLATFORM_TONE[reason];
      expect(classifyRoomCommandFailure<typeof state>(rejectedRoomCommand(reason))).toBe(tone);
      expect(classifyRoomCommandFailure(domainRejectedRoomCommand(state, reason))).toBe(tone);
    },
  );

  it('a game rule decision is a notice', () => {
    expect(
      classifyRoomCommandFailure<typeof state>(rejectedRoomCommand('phase_not_expirable')),
    ).toBe('notice');
    expect(
      classifyRoomCommandFailure(domainRejectedRoomCommand(state, 'deadline_not_reached')),
    ).toBe('notice');
  });

  it.each(['network', 'timeout', 'server', 'throttled'] as const)(
    'an undelivered command (%s) is an error',
    (cause) => {
      expect(classifyRoomCommandFailure<typeof state>(undeliveredRoomCommand(cause))).toBe('error');
    },
  );

  it('a cancelled link is an error and an unavailable room is gone', () => {
    expect(classifyRoomCommandFailure<typeof state>({ kind: 'cancelled', commandId: 'c' })).toBe(
      'error',
    );
    expect(classifyRoomCommandFailure<typeof state>({ kind: 'unavailable', commandId: 'c' })).toBe(
      'roomGone',
    );
  });

  it('fails fast on a successful command', () => {
    expect(() => classifyRoomCommandFailure(successfulRoomCommand(state))).toThrow('[FAIL-FAST]');
  });
});

describe('presentRoomCommandFailure', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each<[string, Outcome]>([
    ['rejected no_state', rejectedRoomCommand('no_state')],
    ['domain-rejected no_state', domainRejectedRoomCommand(state, 'no_state')],
    ['unavailable', { kind: 'unavailable', commandId: 'gone' }],
  ])('a room the server no longer has (%s) is an alert leaving for Home', (_, outcome) => {
    presentRoomCommandFailure('入座失败', outcome, '房间不存在或已解散');
    expect(showActionAlert).toHaveBeenCalledWith(
      '入座失败',
      '房间不存在或已解散',
      LEAVE_GONE_ROOM_ACTION,
    );
    expect(showErrorToast).not.toHaveBeenCalled();
    expect(showNoticeToast).not.toHaveBeenCalled();
  });

  it.each<[string, Outcome]>([
    ['a platform rule rejection', rejectedRoomCommand('seat_taken')],
    ['a game rule decision', domainRejectedRoomCommand(state, 'deadline_not_reached')],
  ])('%s is a neutral notice', (_, outcome) => {
    presentRoomCommandFailure('入座失败', outcome, '3号座位已被占用，请选择其他位置。');
    expect(showNoticeToast).toHaveBeenCalledWith('入座失败', '3号座位已被占用，请选择其他位置。');
    expect(showErrorToast).not.toHaveBeenCalled();
    expect(showActionAlert).not.toHaveBeenCalled();
  });

  it.each<[string, Outcome]>([
    ['an undelivered command', undeliveredRoomCommand('network')],
    ['a rate-limited command', undeliveredRoomCommand('throttled')],
    ['a platform fault', rejectedRoomCommand('command_id_conflict')],
  ])('%s is an error toast', (_, outcome) => {
    presentRoomCommandFailure('入座失败', outcome, '请稍后重试');
    expect(showErrorToast).toHaveBeenCalledWith('入座失败', '请稍后重试');
    expect(showNoticeToast).not.toHaveBeenCalled();
    expect(showActionAlert).not.toHaveBeenCalled();
  });
});
