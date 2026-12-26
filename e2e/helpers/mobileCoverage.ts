const core = [
  'ui-home/home',
  'ui-home/join',
  'ui-home/config-werewolf',
  'ui-components/overlay-decision',
  'ui-components/overlay-info-tall',
  'ui-components/overlay-picker',
  'ui-components/overlay-panel',
  'werewolf/sheriff',
  'storyrelay/writing',
];

/** Local consumers can narrow the catalogue, never the PR or scheduled sweep. */
export function mobileCoverage<T extends { group: string; scene: string }>(
  catalogue: readonly T[],
  requested: string | undefined,
  weekly: boolean,
) {
  const groups = requested && requested !== '*' && !weekly ? requested.split(',') : [];
  for (const group of groups) {
    if (!catalogue.some((entry) => entry.group === group))
      throw new Error(`Missing Playground group: ${group}`);
  }
  const selected = (group: string) => !groups.length || groups.includes(group);
  const scenes = catalogue.filter((entry) => selected(entry.group));
  const sample = new Set(core.filter((key) => selected(key.split('/')[0]!)));
  for (const key of sample) {
    if (!scenes.some((entry) => `${entry.group}/${entry.scene}` === key))
      throw new Error(`Missing mobile scene: ${key}`);
  }
  return { scenes, sample };
}

/** Cross each class boundary on the same mounted page rather than capturing every width. */
export function layoutSizes(weekly: boolean) {
  const sizes = [
    [320, 568],
    [360, 800],
    [430, 932],
    [844, 390],
    [768, 1024],
  ] as const;
  return weekly
    ? ([...sizes, [599, 844], [600, 844], [839, 900], [840, 900], [1024, 768]] as const)
    : sizes;
}
