import { defineConfig } from '@playwright/test';

/** Takes the pictures in docs/screenshots. Run through scripts/stack.sh screenshots. */
export default defineConfig({
  testDir: 'tests/screenshots',
  timeout: 60_000,
  workers: 1,
  use: { baseURL: process.env.ORIGIN, locale: 'en-US' },
});
