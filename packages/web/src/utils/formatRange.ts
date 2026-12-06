/** A count range in copy (「4–8 人」): both ends come from engine constants, the unit from the sentence. */
export function formatRange(min: number, max: number, unit: string): string {
  return `${min}–${max} ${unit}`;
}
