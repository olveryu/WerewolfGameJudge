import { afterEach, describe, expect, it, vi } from 'vitest';

import { fitWholeUnits, measureWholeUnits, type WholeUnitScroller } from '../scrollEdge';

const scroller = (
  bare: number,
  stops: readonly (readonly [size: number, isLead: boolean])[],
): WholeUnitScroller => ({
  bare,
  stops: stops.map(([size, isLead]) => ({ size, isLead })),
});

describe('fitWholeUnits', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    { ratio: 1, height: 230 },
    { ratio: 3, height: 229 },
  ])('fits the painted pinned row at $ratio× during dock entrance', ({ ratio, height }) => {
    vi.stubGlobal('devicePixelRatio', ratio);
    const zone = document.createElement('div');
    const style = getComputedStyle(zone);
    Object.defineProperties(style, {
      borderBlockStartWidth: { value: '0px' },
      borderBlockEndWidth: { value: '0px' },
      paddingBlockStart: { value: '0px' },
    });
    const first = document.createElement('div');
    const next = document.createElement('div');
    const row = document.createElement('div');
    first.className = next.className = 'whole-unit';
    row.className = 'pinned-end-row';
    zone.append(first, next, row);
    Object.defineProperty(zone, 'scrollHeight', { value: 310 });
    Object.defineProperty(row, 'offsetHeight', { value: 76 });
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 492.203125, 320, 75.796875),
    );
    for (const top of [338, 355.125]) {
      vi.spyOn(window, 'getComputedStyle').mockReturnValueOnce(style);
      vi.spyOn(zone, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top, 320, 230));
      for (const [element, start] of [
        [first, 90],
        [next, 154],
      ] as const) {
        const box = new DOMRect(0, top + start, 320, 56);
        vi.spyOn(element, 'getClientRects').mockReturnValue(
          Object.assign([box], { item: (index: number) => (index === 0 ? box : null) }),
        );
        vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(box);
      }
      expect(fitWholeUnits(255.6, [measureWholeUnits(zone, 12)])).toEqual([height]);
    }
  });
  it('lets every scroller take its content when the column holds them all', () => {
    expect(
      fitWholeUnits(300, [
        scroller(10, [
          [60, true],
          [140, false],
        ]),
        scroller(80, [[150, true]]),
      ]),
    ).toEqual([null, null]);
  });

  it('leaves a whole key reachable above pinned chrome even when the status takes the first lead', () => {
    const status = scroller(28, [
      [58, true],
      [99, true],
      [104, false],
    ]);
    const actions = {
      ...scroller(88, [
        [114, true],
        [175, true],
      ]),
      minimum: 127,
    };
    expect(fitWholeUnits(240, [status, actions])).toEqual([58, null]);
    expect(fitWholeUnits(310, [status, actions])).toEqual([null, null]);
    expect(
      fitWholeUnits(240, [
        status,
        scroller(88, [
          [114, true],
          [175, true],
        ]),
      ]),
    ).toEqual([null, 114]);
  });

  it('does not reserve the whole action stack when the first stop already exposes a row', () => {
    const status = scroller(28, [[100, true]]);
    const actions = {
      ...scroller(70, [
        [130, true],
        [210, true],
      ]),
      minimum: 126,
    };
    expect(fitWholeUnits(240, [status, actions])).toEqual([null, 130]);
  });

  it('ends a scroller under its last unit that fits, its next unit giving way to another lead', () => {
    // The information's records (140) would not leave the zone its key row (170): the
    // information ends under its status sentence and the zone shows its keys whole.
    expect(
      fitWholeUnits(300, [
        scroller(10, [
          [60, true],
          [140, false],
          [160, false],
        ]),
        scroller(80, [
          [170, true],
          [260, false],
        ]),
      ]),
    ).toEqual([60, 170]);
  });

  it('gives the information its records before the host section that follows the viewer', () => {
    expect(
      fitWholeUnits(300, [
        scroller(10, [
          [60, true],
          [120, false],
        ]),
        scroller(80, [
          [150, true],
          [240, false],
        ]),
      ]),
    ).toEqual([null, 150]);
  });

  it('ends a lone scroller under the last unit its cap holds', () => {
    expect(
      fitWholeUnits(180, [
        scroller(0, [
          [50, true],
          [190, false],
          [195, false],
        ]),
      ]),
    ).toEqual([50]);
  });

  it('gives a scroller that holds none of its units what the others leave, so it scrolls', () => {
    expect(
      fitWholeUnits(200, [
        scroller(10, [[80, true]]),
        scroller(70, [
          [250, true],
          [300, false],
        ]),
      ]),
    ).toEqual([null, 120]);
  });
});
