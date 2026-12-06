import type { RoomCommandFlight, RoomHostPress } from '../hostManagementActions';
import { COMMAND_IN_FLIGHT_REASON } from '../RoomAction';
import { buildRoundRecordHostAction } from '../roundRecordAction';

const IDLE: RoomCommandFlight = { isSubmitting: false, pendingActionKey: null };
const inFlight = (pendingActionKey: string): RoomCommandFlight => ({
  isSubmitting: true,
  pendingActionKey,
});

function hostRecord(press: RoomHostPress, hasSettledRecord = true) {
  return buildRoundRecordHostAction({
    key: 'last-night',
    label: hasSettledRecord ? '昨夜信息' : '查看昨夜信息',
    cellLabel: '昨夜信息',
    icon: 'moon-outline',
    testID: 'last-night-button',
    confirmation: { title: '查看昨夜信息？' },
    hasSettledRecord,
    press,
  });
}

describe('host record cell', () => {
  it('stands in the record slot as a resource action with its question', () => {
    expect(hostRecord({ kind: 'view', onPress: vi.fn() })).toMatchObject({
      key: 'last-night',
      category: 'resource',
      confirmation: { title: '查看昨夜信息？' },
      testID: 'last-night-button',
      slot: { kind: 'record', label: '昨夜信息', hasSettledRecord: true },
    });
  });

  it('only opens its panel as a view, reading no flight', () => {
    const onPress = vi.fn();
    const { state } = hostRecord({ kind: 'view', onPress });
    if (state.kind !== 'ready') throw new Error('Expected a ready view key');
    state.onPress();
    expect(onPress).toHaveBeenCalledExactlyOnceWith();
  });

  it('submits under its own key as a command while the room is idle', () => {
    const onPress = vi.fn();
    const { state } = hostRecord({ kind: 'command', flight: IDLE, onPress }, false);
    if (state.kind !== 'ready') throw new Error('Expected a ready command key');
    state.onPress();
    expect(onPress).toHaveBeenCalledExactlyOnceWith('last-night');
  });

  it('is busy for its own command and held while another runs', () => {
    expect(
      hostRecord({ kind: 'command', flight: inFlight('last-night'), onPress: vi.fn() }, false)
        .state,
    ).toEqual({ kind: 'busy' });
    expect(
      hostRecord({ kind: 'command', flight: inFlight('start-game'), onPress: vi.fn() }, false)
        .state,
    ).toEqual({ kind: 'blocked', reason: COMMAND_IN_FLIGHT_REASON });
  });
});
