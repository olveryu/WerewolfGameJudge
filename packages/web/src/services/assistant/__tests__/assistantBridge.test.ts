import { act, renderHook } from '@testing-library/react';

import {
  registerAssistantBridge,
  requestAssistantAsk,
  useAssistantAvailable,
} from '@/services/assistant/assistantBridge';

describe('assistantBridge', () => {
  it("reports availability only for the mounted game's window and forwards asks to it", () => {
    const werewolf = renderHook(() => useAssistantAvailable('werewolf'));
    const avalon = renderHook(() => useAssistantAvailable('avalon'));
    expect(werewolf.result.current).toBe(false);

    const listener = vi.fn();
    let unregister = () => {};
    act(() => {
      unregister = registerAssistantBridge('werewolf', listener, vi.fn());
    });
    expect(werewolf.result.current).toBe(true);
    expect(avalon.result.current).toBe(false);

    const request = { ask: { kind: 'roleIntro', roleId: 'seer' }, displayText: '介绍预言家' };
    requestAssistantAsk('werewolf', request);
    expect(listener).toHaveBeenCalledWith(request);
    expect(() => requestAssistantAsk('avalon', request)).toThrow(
      'avalon assistant ask without its mounted window',
    );

    act(() => unregister());
    expect(werewolf.result.current).toBe(false);
  });

  it('never holds two windows: a second register fails fast', () => {
    const unregister = registerAssistantBridge('werewolf', vi.fn(), vi.fn());
    expect(() => registerAssistantBridge('avalon', vi.fn(), vi.fn())).toThrow(
      'avalon assistant mounted while werewolf is still mounted',
    );
    unregister();
    expect(() => unregister()).toThrow('unregistered by a window it does not hold');
  });

  it('fails fast on an ask without a mounted window', () => {
    expect(() =>
      requestAssistantAsk('werewolf', { ask: { kind: 'chat' }, displayText: 'x' }),
    ).toThrow('werewolf assistant ask without its mounted window');
  });
});
