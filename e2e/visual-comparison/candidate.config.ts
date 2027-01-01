import { defineConfig } from '@playwright/test';

import comparison from './playwright.config';

/** Only an explicit candidate build uses this config. PR and main use the strict comparator. */
export default defineConfig({ ...comparison, projects: [{ name: 'candidate-review' }] });
