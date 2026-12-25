import { defineConfig, devices } from '@playwright/test';

const phone = /phone\.test\.ts/;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 40_000,
  retries: 0,
  use: { baseURL: 'http://localhost:13100', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', testIgnore: phone },
    { name: 'android', testMatch: phone, use: devices['Pixel 7'] },
    // Safari's engine with the screen of an iPhone. Not Safari itself: see docs/testing.md.
    { name: 'iphone', testMatch: phone, use: devices['iPhone 15'] },
  ],
});
