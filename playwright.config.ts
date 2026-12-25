import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 40_000,
  retries: 0,
  use: { baseURL: 'http://localhost:13100', trace: 'retain-on-failure' },
});
