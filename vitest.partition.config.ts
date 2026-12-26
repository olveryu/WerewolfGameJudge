import { configDefaults, defineConfig } from 'vitest/config';

import root from './vitest.config';

// Only explicitly partitioned runs read this variable. Nested fixture runs and releases
// use the unfiltered default config, even when they inherit the parent's environment.
const night = 'scripts/integration/new-game-night.test.mjs';
const integration = 'scripts/integration/**/*.test.mjs';

/** Select disjoint whole files; titles and CLI substring filters are not scheduling inputs. */
export function rootPartition(group: string | undefined) {
  switch (group) {
    case 'local':
      return { exclude: [...configDefaults.exclude, integration] };
    case 'integration':
      return { include: [integration] };
    case '1':
      return { exclude: [...configDefaults.exclude, night] };
    case '2':
      return { include: [night] };
    default:
      throw new Error(`Unknown ROOT_TEST_GROUP: ${group}`);
  }
}

export default defineConfig(() => {
  const group = process.env.ROOT_TEST_GROUP;
  // Tooling such as Knip loads every config outside a partitioned test run.
  if (group === undefined) return root;
  return { ...root, test: { ...root.test, ...rootPartition(group) } };
});
