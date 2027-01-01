import { expect, it } from 'vitest';

import { summarizeCapacity } from './lib/roomCapacitySummary.mjs';

it('includes early outliers, constant counters and nested SQL costs in all 20 observations', () => {
  const samples = Array.from({ length: 20 }, (_, index) => ({
    latencyMs: 20 - index,
    commands: 3,
    alarms: index === 0 ? 4 : 1,
    effects: index === 1 ? 0 : 2,
    bytes: 4096 * (index % 2),
    totals: { receipt: { read: index, written: 1 } },
  }));
  expect(summarizeCapacity(samples)).toMatchObject({
    latencyMs: { constant: false, min: 1, p50: 10, p95: 19, max: 20, sum: 210 },
    commands: { constant: true, min: 3, max: 3, sum: 60 },
    alarms: { constant: false, max: 4, sum: 23 },
    effects: { constant: false, min: 0, sum: 38 },
    bytes: { constant: false, sum: 40960 },
    totals: { receipt: { read: { sum: 190 }, written: { constant: true, sum: 20 } } },
  });
});

it('does not silently mix incomplete samples', () => {
  expect(() => summarizeCapacity([{ read: 1 }, { written: 1 }])).toThrow(/Inconsistent/);
  expect(() => summarizeCapacity([1, null])).toThrow(/Invalid/);
});
