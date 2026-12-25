import { storage } from '@/platform/storage/localStorage';
import {
  clearAssistantMessages,
  readAssistantMessages,
  writeAssistantMessages,
} from '@/services/assistant/assistantMessageStore';
import {
  readAssistantBubblePosition,
  writeAssistantBubblePosition,
} from '@/services/assistant/assistantPositionStore';

describe('assistant local stores', () => {
  const owner = {
    gameType: 'werewolf',
    userId: 'user-1',
    roomId: 'room-1',
    isSeated: true,
  } as const;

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

    expect(readAssistantMessages(owner)).toEqual({ messages: messages.slice(1), discard: null });
    clearAssistantMessages(owner);
    expect(readAssistantMessages(owner)).toEqual({ messages: [], discard: null });
  });

  it('isolates messages by game, user, room instance and viewer perspective', () => {
    writeAssistantMessages(owner, [{ id: '1', role: 'user', content: 'room one', timestamp: 1 }]);

    expect(readAssistantMessages({ ...owner, userId: 'user-2' }).messages).toEqual([]);
    expect(readAssistantMessages({ ...owner, roomId: 'room-2' }).messages).toEqual([]);
    expect(readAssistantMessages({ ...owner, gameType: 'avalon' }).messages).toEqual([]);
    expect(readAssistantMessages({ ...owner, isSeated: false }).messages).toEqual([]);
    expect(storage.getString('@assistant:messages:werewolf:user-1:room-1')).toBeDefined();
  });

  const MESSAGES_KEY = '@assistant:messages:werewolf:user-1:room-1';
  const POSITION_KEY = '@assistant:bubble-position:user-1';
  const message = { id: '1', role: 'user', content: 'x', timestamp: 1 } as const;

  // Discardable UI state: a bad entry reads as the default without side effects (the read runs in
  // render); its discard logs it (paths and codes, never the text) and removes it, so the next read
  // starts clean (discardableEntry.ts).
  it.each([
    ['not JSON', '{"version":1,"messages":[{"content":"私聊内容"', 'invalid_json'],
    [
      'an empty reply',
      { version: 1, messages: [{ ...message, role: 'assistant', content: '' }] },
      'invalid_schema',
    ],
    ['an empty ID', { version: 1, messages: [{ ...message, id: '' }] }, 'invalid_schema'],
    ['a system role', { version: 1, messages: [{ ...message, role: 'system' }] }, 'invalid_schema'],
    [
      'a negative timestamp',
      { version: 1, messages: [{ ...message, timestamp: -1 }] },
      'invalid_schema',
    ],
    ['an extra field', { version: 1, messages: [{ ...message, extra: true }] }, 'invalid_schema'],
    ['another version', { version: 2, messages: [message] }, 'invalid_schema'],
    [
      'duplicate IDs',
      { version: 1, messages: [message, { ...message, content: 'y' }] },
      'duplicate_id',
    ],
  ])('discards stored messages with %s', (_case, stored, kind) => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    storage.set(MESSAGES_KEY, typeof stored === 'string' ? stored : JSON.stringify(stored));

    const loaded = readAssistantMessages(owner);
    expect(loaded.messages).toEqual([]);
    expect(storage.getString(MESSAGES_KEY)).toBeDefined();
    expect(errorSpy).not.toHaveBeenCalled();

    loaded.discard?.();
    expect(storage.getString(MESSAGES_KEY)).toBeUndefined();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith(
      '[Assistant] Stored assistant messages discarded',
      expect.objectContaining({ kind }),
    );
    const fields: unknown = errorSpy.mock.calls[0]?.[1];
    expect(fields).toMatchObject({
      gameType: 'werewolf',
      roomId: 'room-1',
      reason: 'stored_entry_discarded',
      kind,
    });
    expect(JSON.stringify(fields)).not.toContain('私聊内容');
    expect(readAssistantMessages(owner)).toEqual({ messages: [], discard: null });
    errorSpy.mockRestore();
  });

  // The discard is a compare-and-delete (discardableEntry.ts): a conversation written after the
  // read has replaced the bad entry, so the discard leaves it and logs nothing.
  it('keeps stored messages written after reading a bad entry', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    storage.set(MESSAGES_KEY, '{"version":1,"messages":[');

    const loaded = readAssistantMessages(owner);
    writeAssistantMessages(owner, [message]);
    expect(loaded.discard).not.toBeNull();
    loaded.discard?.();
    expect(readAssistantMessages(owner)).toEqual({ messages: [message], discard: null });
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  // Writes fail fast: the app writes only settled messages, so an invalid one is a bug.
  it('refuses to persist an empty or duplicate message', () => {
    expect(() =>
      writeAssistantMessages(owner, [{ ...message, role: 'assistant', content: '' }]),
    ).toThrow('[FAIL-FAST] Assistant messages to persist are invalid');
    expect(() => writeAssistantMessages(owner, [message, message])).toThrow('[FAIL-FAST]');
    expect(storage.getString(MESSAGES_KEY)).toBeUndefined();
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
    expect(readAssistantMessages(owner)).toEqual({ messages: [], discard: null });
    expect(readAssistantBubblePosition('user-1')).toEqual({ position: null, discard: null });
  });

  it('persists one finite bubble position per user, app-wide', () => {
    writeAssistantBubblePosition('user-1', { x: 12.5, y: 30 });
    expect(readAssistantBubblePosition('user-1')).toEqual({
      position: { x: 12.5, y: 30 },
      discard: null,
    });
    expect(readAssistantBubblePosition('user-2').position).toBeNull();
    expect(storage.getString('@assistant:bubble-position:user-1')).toBeDefined();
  });

  it.each([
    ['not JSON', '{"version":1,"x":'],
    ['a non-finite coordinate', JSON.stringify({ version: 1, x: Number.NaN, y: 1 })],
    ['an extra field', JSON.stringify({ version: 1, x: 1, y: 2, extra: true })],
    ['another version', JSON.stringify({ version: 2, x: 1, y: 2 })],
  ])('discards a stored bubble position with %s', (_case, raw) => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    storage.set(POSITION_KEY, raw);

    const loaded = readAssistantBubblePosition('user-1');
    expect(loaded.position).toBeNull();
    expect(storage.getString(POSITION_KEY)).toBe(raw);
    expect(errorSpy).not.toHaveBeenCalled();

    loaded.discard?.();
    expect(storage.getString(POSITION_KEY)).toBeUndefined();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls[0]?.[1]).toMatchObject({ reason: 'stored_entry_discarded' });
    expect(readAssistantBubblePosition('user-1')).toEqual({ position: null, discard: null });
    errorSpy.mockRestore();
  });

  it('rejects a position write that is not finite', () => {
    expect(() => writeAssistantBubblePosition('user-1', { x: Number.NaN, y: 0 })).toThrow(
      '[FAIL-FAST]',
    );
    expect(storage.getString(POSITION_KEY)).toBeUndefined();
  });
});
