/**
 * useScopedDraft: a draft survives only for the exact scope that wrote
 * it; a changed scope is cleared silently, an undecodable slot is logged
 * and cleared, neither is carried over; an empty draft removes the slot.
 */
import { act, renderHook } from '@testing-library/react';
import { z } from 'zod';

import { type ScopedDraftStorage, useScopedDraft } from '../useScopedDraft';

interface Draft {
  readonly seats: readonly number[];
}

const INITIAL: Draft = { seats: [] };
const schema: z.ZodType<Draft> = z.strictObject({ seats: z.array(z.number()) });

function memoryStorage(): ScopedDraftStorage & { readonly map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getString: (key) => map.get(key),
    set: (key, value) => void map.set(key, value),
    remove: (key) => void map.delete(key),
  };
}

const KEY = '@room:draft:test:u1:room-1';

function renderDraft(draftStorage: ScopedDraftStorage, scope: Record<string, string | number>) {
  return renderHook(
    (props: { scope: Record<string, string | number> }) =>
      useScopedDraft<Draft>({
        namespace: 'test',
        userId: 'u1',
        roomId: 'room-1',
        scope: props.scope,
        initial: INITIAL,
        schema,
        draftStorage,
      }),
    { initialProps: { scope } },
  );
}

describe('useScopedDraft', () => {
  it('persists edits under the scope and reads them back on remount', () => {
    const draftStorage = memoryStorage();
    const first = renderDraft(draftStorage, { step: 'wolfKill', actor: 2 });
    act(() => first.result.current.updateDraft((current) => ({ seats: [...current.seats, 4] })));
    expect(first.result.current.draft).toEqual({ seats: [4] });
    expect(JSON.parse(draftStorage.map.get(KEY) ?? 'null')).toMatchObject({
      value: { seats: [4] },
    });
    first.unmount();

    const second = renderDraft(draftStorage, { step: 'wolfKill', actor: 2 });
    expect(second.result.current.draft).toEqual({ seats: [4] });
  });

  it('clears the slot when any scope field changes', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const draftStorage = memoryStorage();
    const { result, rerender } = renderDraft(draftStorage, { step: 'wolfKill', actor: 2 });
    act(() => result.current.setDraft({ seats: [1, 2] }));
    rerender({ scope: { step: 'witchAction', actor: 2 } });
    expect(result.current.draft).toEqual(INITIAL);
    expect(draftStorage.map.has(KEY)).toBe(false);
    // A stale scope is the normal end of a draft, not bad data: no log.
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('does not carry an edit across a scope round-trip (A → B → A reads the slot, which was cleared)', () => {
    const draftStorage = memoryStorage();
    const { result, rerender } = renderDraft(draftStorage, { step: 'wolfKill', actor: 2 });
    act(() => result.current.setDraft({ seats: [1, 2] }));
    // Host takes over a bot mid-step (actor changes), then releases it.
    rerender({ scope: { step: 'wolfKill', actor: 5 } });
    expect(result.current.draft).toEqual(INITIAL);
    rerender({ scope: { step: 'wolfKill', actor: 2 } });
    expect(result.current.draft).toEqual(INITIAL);
    expect(draftStorage.map.has(KEY)).toBe(false);
  });

  // Discardable UI state (packages/web/AGENTS.md): a bad slot is logged with its scope (paths and
  // codes, never the value), removed and read as the initial draft.
  it.each([
    ['not JSON', '{"version":1,"scopeKey":'],
    [
      'a value the schema rejects',
      JSON.stringify({
        version: 1,
        scopeKey: '{"actor":2,"step":"wolfKill"}',
        value: { seats: ['x'] },
      }),
    ],
    [
      'another envelope version',
      JSON.stringify({
        version: 2,
        scopeKey: '{"actor":2,"step":"wolfKill"}',
        value: { seats: [1] },
      }),
    ],
  ])(
    'logs and clears an undecodable slot (%s) instead of falling back to a partial value',
    (_case, raw) => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const draftStorage = memoryStorage();
      draftStorage.set(KEY, raw);
      const { result } = renderDraft(draftStorage, { step: 'wolfKill', actor: 2 });
      expect(result.current.draft).toEqual(INITIAL);
      expect(draftStorage.map.has(KEY)).toBe(false);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledWith(
        '[ScopedDraft] Stored scoped draft discarded',
        expect.objectContaining({
          namespace: 'test',
          roomId: 'room-1',
          reason: 'stored_entry_discarded',
        }),
      );
      expect(JSON.stringify(errorSpy.mock.calls[0]?.[1])).not.toContain('"x"');
      errorSpy.mockRestore();
    },
  );

  it('removes the slot when the draft returns to its initial value', () => {
    const draftStorage = memoryStorage();
    const { result } = renderDraft(draftStorage, { step: 'wolfKill', actor: 2 });
    act(() => result.current.setDraft({ seats: [3] }));
    expect(draftStorage.map.has(KEY)).toBe(true);
    act(() => result.current.clear());
    expect(result.current.draft).toEqual(INITIAL);
    expect(draftStorage.map.has(KEY)).toBe(false);
  });
});
