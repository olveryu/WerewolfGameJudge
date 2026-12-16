import type { D1Migration } from '@cloudflare/vitest-plugin';

declare global {
  namespace Cloudflare {
    interface Env {
      TEST_MIGRATIONS: D1Migration[];
      MATCH_BENCHMARK: boolean;
      MATCH_BASELINE_DB: D1Database;
    }
  }
}

export {};
