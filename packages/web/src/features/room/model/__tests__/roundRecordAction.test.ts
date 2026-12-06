import { pressRoomKey, roomKeyState } from '@/test-utils/keyGroup';

import type { RoomHostPress } from '../hostManagementActions';
import { COMMAND_IN_FLIGHT_REASON } from '../RoomAction';
import { buildRoundRecordHostAction } from '../roundRecordAction';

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
    expect(hostRecord({ kind: 'open', onPress: vi.fn() })).toMatchObject({
      key: 'last-night',
      category: 'resource',
      confirmation: { title: '查看昨夜信息？' },
      testID: 'last-night-button',
      slot: { kind: 'record', label: '昨夜信息', hasSettledRecord: true },
    });
  });

  it('only opens its panel as an open key, whatever the room has in flight', () => {
    const onPress = vi.fn();
    const record = hostRecord({ kind: 'open', onPress });
    expect(roomKeyState(record, { inFlight: true, pendingKey: 'start-game' })).toEqual({
      kind: 'ready',
      onPress,
    });
    pressRoomKey(record);
    expect(onPress).toHaveBeenCalledExactlyOnceWith();
  });

  it('submits under its own key as a submit key while the room is idle', () => {
    const submit = vi.fn(() => Promise.resolve());
    pressRoomKey(hostRecord({ kind: 'submit', submit }, false));
    expect(submit).toHaveBeenCalledExactlyOnceWith('last-night');
  });

  it('is busy for its own command and held while another runs', () => {
    const record = hostRecord({ kind: 'submit', submit: vi.fn() }, false);
    expect(roomKeyState(record, { inFlight: true, pendingKey: 'last-night' })).toEqual({
      kind: 'busy',
    });
    expect(roomKeyState(record, { inFlight: true, pendingKey: 'start-game' })).toEqual({
      kind: 'blocked',
      reason: COMMAND_IN_FLIGHT_REASON,
    });
  });
});
