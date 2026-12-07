import { busyKeyAttributes, IDLE_KEY_GROUP_FLIGHT, KeyLook, keyLookOf } from '../keyPress';

describe('keyLookOf (the one look table)', () => {
  it('draws a key busy while its own work runs, held while another runs, idle otherwise', () => {
    expect(keyLookOf({ inFlight: true, pendingKey: 'save' }, 'save')).toBe(KeyLook.busy);
    expect(keyLookOf({ inFlight: true, pendingKey: 'remove' }, 'save')).toBe(KeyLook.held);
    // Outside work (no key started it) holds every key.
    expect(keyLookOf({ inFlight: true, pendingKey: null }, 'save')).toBe(KeyLook.held);
    expect(keyLookOf(IDLE_KEY_GROUP_FLIGHT, 'save')).toBe(KeyLook.idle);
  });
});

describe('busyKeyAttributes', () => {
  it('marks a busy key busy and unavailable and swallows its press', () => {
    const onClick = vi.fn();
    const busy = busyKeyAttributes({
      busy: true,
      onClick,
      ariaBusy: undefined,
      ariaDisabled: undefined,
    });
    expect(busy).toMatchObject({ ariaBusy: true, ariaDisabled: true });
    expect(busy.onClick).not.toBe(onClick);
    const idle = busyKeyAttributes({
      busy: false,
      onClick,
      ariaBusy: undefined,
      ariaDisabled: undefined,
    });
    expect(idle.onClick).toBe(onClick);
  });
});
