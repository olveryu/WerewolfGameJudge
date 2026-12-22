/** A run of packs: each pack lands on its own, the run ends in a summary or a dismissal. */
import { act, renderHook } from '@testing-library/react';

import { pickPackLook } from '@/features/gacha/pack/packLook';
import type { GachaCard, GachaOpenResponse } from '@/features/gacha/services/gachaApi';
import { gachaLog } from '@/utils/logger';

import { packLookAt, usePackChain } from '../usePackChain';

const NORMAL_LOOK = pickPackLook('normal');
const GOLDEN_LOOK = pickPackLook('golden');

function card(isNew: boolean): GachaCard {
  return {
    rarity: 'rare',
    rewardType: 'avatar',
    rewardId: 'reward',
    isNew,
    isPityTriggered: false,
    isDuplicate: !isNew,
    shardsAwarded: isNew ? 0 : 2,
  };
}

function pack(packId: string, packType: 'normal' | 'golden' = 'normal'): GachaOpenResponse {
  return {
    packId,
    packType,
    cards: [card(true), card(false), card(false), card(true), card(false)],
    totalShardsAwarded: 6,
    remaining: { normalPacks: 0, goldenPacks: 0 },
  };
}

function setup() {
  const info = vi.spyOn(gachaLog, 'info').mockImplementation(() => {});
  const hook = renderHook(() => usePackChain());
  return { ...hook, info };
}

afterEach(() => vi.restoreAllMocks());

it('opens a three-pack run pack by pack and ends it in the summary', () => {
  const { result, info } = setup();
  act(() => result.current.start(NORMAL_LOOK, 3));
  expect(result.current.view).toMatchObject({ phase: 'pack', index: 0, pack: null, landed: false });
  for (const id of ['a', 'b', 'c']) {
    act(() => result.current.accept(pack(id)));
    act(() => result.current.land());
    expect(result.current.view).toMatchObject({
      phase: 'pack',
      landed: true,
      pack: { packId: id },
    });
    if (id !== 'c') act(() => result.current.next());
  }
  expect(() => result.current.next()).toThrow('[FAIL-FAST]');
  act(() => result.current.take());
  expect(result.current.view).toMatchObject({ phase: 'summary', chain: { planned: 3 } });
  expect(info).toHaveBeenCalledWith('pack chain finished', {
    packType: 'normal',
    opened: 3,
    planned: 3,
    newCount: 6,
    shards: 18,
  });
  act(() => result.current.take());
  expect(result.current.view.phase).toBe('dismissed');
  act(() => result.current.reopen());
  expect(result.current.view.phase).toBe('summary');
});

it('先收下 ends a run early and still reports what was planned', () => {
  const { result, info } = setup();
  act(() => result.current.start(GOLDEN_LOOK, 3));
  act(() => result.current.accept(pack('a', 'golden')));
  act(() => result.current.land());
  act(() => result.current.take());
  expect(result.current.view.phase).toBe('dismissed');
  expect(info).toHaveBeenCalledWith(
    'pack chain finished',
    expect.objectContaining({ packType: 'golden', opened: 1, planned: 3 }),
  );
  act(() => result.current.reopen());
  expect(result.current.view.phase).toBe('review');
});

it('a failed request ends the run with the packs already opened', () => {
  const { result, info } = setup();
  act(() => result.current.start(NORMAL_LOOK, 3));
  act(() => result.current.accept(pack('a')));
  act(() => result.current.land());
  act(() => result.current.next());
  act(() => result.current.accept(pack('b')));
  act(() => result.current.land());
  act(() => result.current.next());
  act(() => result.current.fail());
  expect(result.current.view).toMatchObject({ phase: 'summary', chain: { opened: [{}, {}] } });
  expect(info).toHaveBeenCalledTimes(1);
});

it('a run that fails before its first pack goes back to idle without a report', () => {
  const { result, info } = setup();
  act(() => result.current.start(NORMAL_LOOK, 1));
  act(() => result.current.fail());
  expect(result.current.view.phase).toBe('idle');
  expect(info).not.toHaveBeenCalled();
});

it('reads the latest view from a request callback captured before the run started', () => {
  const { result } = setup();
  const { start, accept } = result.current;
  act(() => start(NORMAL_LOOK, 1));
  act(() => accept(pack('a')));
  expect(result.current.view).toMatchObject({ phase: 'pack', pack: { packId: 'a' } });
});

it('fails fast on transitions that do not apply', () => {
  const { result } = setup();
  expect(() => result.current.land()).toThrow('[FAIL-FAST]');
  expect(() => result.current.take()).toThrow('[FAIL-FAST]');
  expect(() => result.current.start(NORMAL_LOOK, 0)).toThrow('[FAIL-FAST]');
  act(() => result.current.start(NORMAL_LOOK, 2));
  expect(() => result.current.start(NORMAL_LOOK, 1)).toThrow('[FAIL-FAST]');
  expect(() => result.current.take()).toThrow('[FAIL-FAST]');
  expect(() => result.current.accept(pack('g', 'golden'))).toThrow('[FAIL-FAST]');
  act(() => result.current.accept(pack('a')));
  expect(() => result.current.accept(pack('b'))).toThrow('[FAIL-FAST]');
  act(() => result.current.land());
  expect(() => result.current.land()).toThrow('[FAIL-FAST]');
});

it('gives the first pack the opened pack’s look and every pack of the run a look of its pool', () => {
  const { result } = setup();
  act(() => result.current.start(GOLDEN_LOOK, 3));
  const { view } = result.current;
  if (view.phase !== 'pack') throw new Error('expected a pack on screen');
  expect(view.chain.packType).toBe('golden');
  expect(packLookAt(view.chain, 0)).toBe(GOLDEN_LOOK);
  expect(view.chain.looks).toHaveLength(3);
  for (const look of view.chain.looks) expect(look.packType).toBe('golden');
  expect(() => packLookAt(view.chain, 3)).toThrow('[FAIL-FAST]');
});
