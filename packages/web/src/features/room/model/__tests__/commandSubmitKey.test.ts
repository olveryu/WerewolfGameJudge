import { KeyLook, keyLookOf } from '@/components/keyPress';

import { commandSubmitKey } from '../commandSubmitKey';

describe('commandSubmitKey', () => {
  it('hands its key to submit as the actionKey (one source)', async () => {
    const submit = vi.fn((_actionKey: string) => Promise.resolve(true));
    const key = commandSubmitKey('sample-key', '示例', submit);
    expect(key).toMatchObject({ key: 'sample-key', label: '示例' });
    await key.action();
    expect(submit).toHaveBeenCalledExactlyOnceWith('sample-key');
  });

  it('is drawn busy for its own command and held for another, by its key', () => {
    const { key } = commandSubmitKey('sample-key', '示例', vi.fn());
    expect(keyLookOf({ inFlight: true, pendingKey: 'sample-key' }, key)).toBe(KeyLook.busy);
    expect(keyLookOf({ inFlight: true, pendingKey: 'other-key' }, key)).toBe(KeyLook.held);
  });

  it('rejects when its command is undelivered, so the key that started it sees the failure', async () => {
    const failure = new Error('undelivered');
    const key = commandSubmitKey('sample-key', '示例', () => Promise.reject(failure));
    await expect(key.action()).rejects.toBe(failure);
  });
});
