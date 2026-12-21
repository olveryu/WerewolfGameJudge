import { describe, expect, it } from 'vitest';

import { fitWholeUnits, type WholeUnitScroller } from '../scrollEdge';

const scroller = (
  bare: number,
  stops: readonly (readonly [size: number, isLead: boolean])[],
): WholeUnitScroller => ({
  bare,
  stops: stops.map(([size, isLead]) => ({ size, isLead })),
});

describe('fitWholeUnits', () => {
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
