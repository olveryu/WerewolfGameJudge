import { commandKeyPress } from '../commandKeyPress';

const IDLE = { isSubmitting: false, pendingActionKey: null };

describe('commandKeyPress', () => {
  it('hands its key to submit as the actionKey (one source)', () => {
    const submit = vi.fn((_actionKey: string) => Promise.resolve(true));
    const key = commandKeyPress(IDLE, 'sample-key', submit);
    expect(key).toMatchObject({ loading: false, disabled: false });
    key.onClick();
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith('sample-key');
  });

  it('is busy while its own key is in flight and held while another key is', () => {
    const submit = vi.fn((_actionKey: string) => Promise.resolve(true));
    expect(
      commandKeyPress({ isSubmitting: true, pendingActionKey: 'sample-key' }, 'sample-key', submit),
    ).toMatchObject({ loading: true, disabled: false });
    expect(
      commandKeyPress({ isSubmitting: true, pendingActionKey: 'other-key' }, 'sample-key', submit),
    ).toMatchObject({ loading: false, disabled: true });
  });
});
