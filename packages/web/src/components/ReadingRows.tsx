/** Label and outcome stay together when a column wraps. Labels are unique within a group. */
export type ReadingFacts = readonly (readonly [label: string, outcome: string])[];

/** Comparable conditions, counts and consequences in reading order. */
export function ReadingRows({
  rows,
  testId,
}: {
  readonly rows: ReadingFacts;
  readonly testId?: string;
}) {
  return (
    <dl className="reading-rows" data-testid={testId}>
      {rows.map(([label, outcome]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{outcome}</dd>
        </div>
      ))}
    </dl>
  );
}
