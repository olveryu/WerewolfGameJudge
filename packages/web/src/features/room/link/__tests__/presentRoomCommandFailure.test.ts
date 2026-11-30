import { presentRoomCommandFailure } from '@/features/room/link/presentRoomCommandFailure';
import { LEAVE_GONE_ROOM_ACTION } from '@/features/room/navigation/roomFlowNavigation';
import type { DispatchOutcome } from '@/platform/realtime/types';
import {
  domainRejectedRoomCommand,
  rejectedRoomCommand,
  testRoomState,
  undeliveredRoomCommand,
} from '@/test-utils/roomCommand';
import { showActionAlert, showErrorToast } from '@/utils/alertPresets';

vi.mock('@/utils/alertPresets', () => ({ showActionAlert: vi.fn(), showErrorToast: vi.fn() }));

const state = testRoomState('werewolf');
type Outcome = DispatchOutcome<typeof state>;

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
  });

  it.each<[string, Outcome]>([
    ['a rejection', rejectedRoomCommand('seat_taken')],
    ['an undelivered command', undeliveredRoomCommand('network')],
  ])('%s leaves the room as it was, so it is an error toast', (_, outcome) => {
    presentRoomCommandFailure('入座失败', outcome, '请稍后重试');
    expect(showErrorToast).toHaveBeenCalledWith('入座失败', '请稍后重试');
    expect(showActionAlert).not.toHaveBeenCalled();
  });
});
