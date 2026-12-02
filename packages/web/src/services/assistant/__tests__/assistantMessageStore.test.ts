import {
  clearAssistantMessages,
  readAssistantMessages,
  writeAssistantMessages,
} from '@/services/assistant/assistantMessageStore';
import {
  readAssistantBubblePosition,
  writeAssistantBubblePosition,
} from '@/services/assistant/assistantPositionStore';
import { storage } from '@/services/infra/localStorage';

describe('assistant local stores', () => {
  const owner = { gameType: 'werewolf', userId: 'user-1', roomId: 'room-1' } as const;

  beforeEach(() => {
    localStorage.clear();
  });

  it('persists the newest fifty strict messages', () => {
    const messages = Array.from({ length: 51 }, (_, index) => ({
      id: `message-${index}`,
      role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: `content-${index}`,
      timestamp: index,
    }));

    writeAssistantMessages(owner, messages);

    expect(readAssistantMessages(owner)).toEqual(messages.slice(1));
    clearAssistantMessages(owner);
    expect(readAssistantMessages(owner)).toEqual([]);
  });

  it('isolates messages by game, user and room instance', () => {
    writeAssistantMessages(owner, [{ id: '1', role: 'user', content: 'room one', timestamp: 1 }]);

    expect(readAssistantMessages({ ...owner, userId: 'user-2' })).toEqual([]);
    expect(readAssistantMessages({ ...owner, roomId: 'room-2' })).toEqual([]);
    expect(readAssistantMessages({ ...owner, gameType: 'avalon' })).toEqual([]);
    expect(storage.getString('@assistant:messages:werewolf:user-1:room-1')).toBeDefined();
  });

  it.each([
    [{ id: '', role: 'user', content: 'x', timestamp: 1 }],
    [{ id: '1', role: 'system', content: 'x', timestamp: 1 }],
    [{ id: '1', role: 'user', content: 'x', timestamp: -1 }],
    [{ id: '1', role: 'user', content: 'x', timestamp: 1, extra: true }],
  ])('rejects malformed stored messages', (message) => {
    storage.set(
      '@assistant:messages:werewolf:user-1:room-1',
      JSON.stringify({ version: 1, messages: [message] }),
    );
    expect(() => readAssistantMessages(owner)).toThrow();
  });

  it('does not read the old werewolf keys (no migration)', () => {
    storage.set(
      '@werewolf:ai-chat:messages:user-1:room-1',
      JSON.stringify({
        version: 1,
        messages: [{ id: '1', role: 'user', content: 'x', timestamp: 1 }],
      }),
    );
    storage.set(
      '@werewolf:ai-chat:bubble-position:user-1',
      JSON.stringify({ version: 1, x: 1, y: 2 }),
    );
    expect(readAssistantMessages(owner)).toEqual([]);
    expect(readAssistantBubblePosition('user-1')).toBeNull();
  });

  it('persists one finite bubble position per user, app-wide', () => {
    writeAssistantBubblePosition('user-1', { x: 12.5, y: 30 });
    expect(readAssistantBubblePosition('user-1')).toEqual({ x: 12.5, y: 30 });
    expect(readAssistantBubblePosition('user-2')).toBeNull();
    expect(storage.getString('@assistant:bubble-position:user-1')).toBeDefined();
  });

  it.each([
    { x: Number.NaN, y: 1 },
    { x: 1, y: Number.POSITIVE_INFINITY },
    { x: 1, y: 2, extra: true },
  ])('rejects malformed bubble coordinates', (position) => {
    storage.set('@assistant:bubble-position:user-1', JSON.stringify({ version: 1, ...position }));
    expect(() => readAssistantBubblePosition('user-1')).toThrow();
  });

  it('rejects a position write that is not finite', () => {
    expect(() => writeAssistantBubblePosition('user-1', { x: Number.NaN, y: 0 })).toThrow();
  });
});
