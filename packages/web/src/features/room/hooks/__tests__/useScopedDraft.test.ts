/**
 * useScopedDraft: a draft survives only for the exact scope that wrote
 * it; a changed scope is cleared silently, an undecodable slot is logged
 * and cleared, neither is carried over; an empty draft removes the slot.
 */
import { act, renderHook } from '@testing-library/react';
import { z } from 'zod';

import { readScopedDraft } from '../../services/scopedDraftStore';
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

function renderDraft(
  draftStorage: ScopedDraftStorage,
  scope: Record<string, string | number>,
  options: { readonly strict?: boolean; readonly onDiscarded?: () => void } = {},
) {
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
        ...(options.onDiscarded === undefined ? {} : { onDiscarded: options.onDiscarded }),
      }),
    {
      initialProps: { scope },
      // As main.tsx renders the app: Strict Mode at the root (a wrapper component would not
      // replay the hook's effects).
      reactStrictMode: options.strict === true,
    },
  );
}

const BAD_SLOT = '{"version":1,"scopeKey":';

describe('useScopedDraft', () => {
  it('does not let a late response erase another edit after leaving and returning to a scope', () => {
    const { result, rerender } = renderDraft(memoryStorage(), { step: 1 });
    const original = result.current;
    rerender({ scope: { step: 2 } });
    rerender({ scope: { step: 1 } });
    act(() => result.current.setDraft({ seats: [2] }));
    act(original.clear);
    expect(result.current.draft).toEqual({ seats: [2] });
  });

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

  // Render must be pure (react.dev "Components and Hooks must be pure"; the React Compiler is on):
  // the read only reads and returns the removal, the hook runs it in an Effect.
  it('reads without side effects; the returned discard logs and removes a bad slot', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const draftStorage = memoryStorage();
    draftStorage.set(KEY, BAD_SLOT);
    const slot = { namespace: 'test', userId: 'u1', roomId: 'room-1' };

    const loaded = readScopedDraft(draftStorage, slot, '{"actor":2}', INITIAL, schema);
    expect(loaded.value).toEqual(INITIAL);
    expect(draftStorage.map.get(KEY)).toBe(BAD_SLOT);
    expect(errorSpy).not.toHaveBeenCalled();

    loaded.discard?.();
    expect(draftStorage.map.has(KEY)).toBe(false);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(readScopedDraft(draftStorage, slot, '{"actor":2}', INITIAL, schema)).toEqual({
      value: INITIAL,
      discard: null,
    });
    errorSpy.mockRestore();
  });

  it('reads a stale scope without side effects; its discard removes the slot without a log', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const draftStorage = memoryStorage();
    const stale = JSON.stringify({ version: 1, scopeKey: '{"actor":5}', value: { seats: [1] } });
    draftStorage.set(KEY, stale);
    const slot = { namespace: 'test', userId: 'u1', roomId: 'room-1' };

    const loaded = readScopedDraft(draftStorage, slot, '{"actor":2}', INITIAL, schema);
    expect(loaded.value).toEqual(INITIAL);
    expect(draftStorage.map.get(KEY)).toBe(stale);

    loaded.discard?.();
    expect(draftStorage.map.has(KEY)).toBe(false);
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  // The discard is a compare-and-delete (discardableEntry.ts): a slot rewritten after the read
  // replaced the bad or stale one, so the discard leaves it and logs nothing.
  it.each([
    ['a bad slot', BAD_SLOT],
    [
      'a stale scope',
      JSON.stringify({ version: 1, scopeKey: '{"actor":5}', value: { seats: [1] } }),
    ],
  ])('keeps a slot rewritten after reading %s', (_case, raw) => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const draftStorage = memoryStorage();
    draftStorage.set(KEY, raw);
    const slot = { namespace: 'test', userId: 'u1', roomId: 'room-1' };

    const loaded = readScopedDraft(draftStorage, slot, '{"actor":2}', INITIAL, schema);
    const rewritten = JSON.stringify({
      version: 1,
      scopeKey: '{"actor":2}',
      value: { seats: [3] },
    });
    draftStorage.set(KEY, rewritten);
    loaded.discard?.();
    expect(loaded.discard).not.toBeNull();
    expect(draftStorage.map.get(KEY)).toBe(rewritten);
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  // Strict Mode replays the mount Effect in development; the replayed discard finds the slot
  // already removed (compare-and-delete), so it logs once there as in production.
  it('under Strict Mode discards a bad slot after mounting and logs it once', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const draftStorage = memoryStorage();
    draftStorage.set(KEY, BAD_SLOT);
    const { result } = renderDraft(draftStorage, { step: 'wolfKill', actor: 2 }, { strict: true });
    expect(result.current.draft).toEqual(INITIAL);
    expect(draftStorage.map.has(KEY)).toBe(false);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });

  it('tells the caller once about an unreadable draft, and never about a stale one', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onDiscarded = vi.fn();
    const draftStorage = memoryStorage();
    draftStorage.map.set(KEY, BAD_SLOT);
    const bad = renderDraft(draftStorage, { step: 'wolfKill' }, { strict: true, onDiscarded });
    expect(onDiscarded).toHaveBeenCalledTimes(1);
    act(() => bad.result.current.setDraft({ seats: [4] }));
    bad.unmount();

    // The slot now belongs to another scope: its normal end, nothing lost.
    renderDraft(draftStorage, { step: 'seerCheck' }, { strict: true, onDiscarded });
    expect(draftStorage.map.has(KEY)).toBe(false);
    expect(onDiscarded).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });

  // Writing is not discardable: the app writes only values its schema accepts, so a value the
  // schema rejects is a bug — logged with the slot's scope and thrown, nothing stored.
  it('fails fast on writing a value the schema rejects', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const draftStorage = memoryStorage();
    const { result } = renderDraft(draftStorage, { step: 'wolfKill', actor: 2 });
    const invalid = { seats: [1], extra: true };
    expect(() => act(() => result.current.setDraft(invalid))).toThrow(
      '[FAIL-FAST] Scoped draft to persist is invalid',
    );
    expect(draftStorage.map.has(KEY)).toBe(false);
    expect(errorSpy).toHaveBeenCalledWith(
      '[ScopedDraft] Scoped draft to persist is invalid',
      expect.objectContaining({
        namespace: 'test',
        roomId: 'room-1',
        reason: 'draft_write_failed',
      }),
    );
    errorSpy.mockRestore();
  });
});
