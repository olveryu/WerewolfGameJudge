/** Summarize one metric tree for one layout and workload, excluding warm-up. */
export function summarizeCapacity(samples) {
  if (!samples.length) throw new Error('Missing capacity samples');
  if (samples.every(Number.isFinite)) {
    const sorted = samples.toSorted((a, b) => a - b);
    const percentile = (fraction) => sorted[Math.ceil(fraction * sorted.length) - 1];
    const min = sorted[0];
    const max = sorted.at(-1);
    return {
      constant: min === max,
      sum: samples.reduce((sum, value) => sum + value, 0),
      min,
      p50: percentile(0.5),
      p95: percentile(0.95),
      max,
    };
  }
  if (!samples.every((sample) => sample && typeof sample === 'object' && !Array.isArray(sample)))
    throw new Error('Invalid capacity metric');
  const keys = Object.keys(samples[0]);
  if (
    !keys.length ||
    samples.some(
      (sample) =>
        Object.keys(sample).length !== keys.length ||
        keys.some((key) => !Object.hasOwn(sample, key)),
    )
  )
    throw new Error('Inconsistent capacity metrics');
  return Object.fromEntries(
    keys.map((key) => [key, summarizeCapacity(samples.map((sample) => sample[key]))]),
  );
}
