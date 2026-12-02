import type { GameState } from '@game-judge/game-engine/games/werewolf/public';
import { act, renderHook } from '@testing-library/react';

import { useAssistantMessages } from '@/features/assistant/hooks/useAssistantMessages';
import { werewolfAssistant } from '@/games/werewolf/assistant/werewolfAssistant';
import type { LinkSnapshot } from '@/platform/realtime/types';
import { idleLinkSnapshot } from '@/test-utils/linkSnapshot';
import { showErrorToast } from '@/utils/alertPresets';

vi.mock('@/utils/alertPresets', () => ({
  showDestructiveAlert: vi.fn(),
  showErrorToast: vi.fn(),
  showNoticeToast: vi.fn(),
}));

describe('useAssistantMessages', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('refuses an ask from a stale room owner before changing chat or persistence state', async () => {
    const source = {
      getSnapshot: (): LinkSnapshot<GameState> => idleLinkSnapshot<GameState>(),
    };
    const onReplySettled = vi.fn();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() =>
      useAssistantMessages(
        source,
        werewolfAssistant,
        true,
        { gameType: 'werewolf', userId: 'user-1', roomId: 'room-1' },
        onReplySettled,
      ),
    );

    act(() => result.current.setInputText('分析当前局势'));
    await act(() => result.current.handleSend());

    // A context that cannot be built is a bug: reported (handleError), told to the player, not sent.
    expect(showErrorToast).toHaveBeenCalledWith('小助手暂时用不了', '请稍后重试');
    expect(fetchMock).not.toHaveBeenCalled();

    expect(result.current.messages).toEqual([]);
    expect(result.current.cooldownRemaining).toBe(0);
    expect(localStorage.length).toBe(0);
    expect(onReplySettled).not.toHaveBeenCalled();
  });
});
