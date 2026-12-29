import { defineConfig, devices } from '@playwright/test';

/** Tries the built demo. Run `pnpm demo` first. Needs no other server. */
export default defineConfig({
  testDir: 'demo/tests',
  timeout: 45_000,
  // Each page runs a whole server, with its database.
  workers: 2,
  use: {
    actionTimeout: 10_000,
    baseURL: 'http://localhost:13300/immich-connect/',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm demo:serve',
    url: 'http://localhost:13300/immich-connect/',
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1200, height: 820 } } },
    { name: 'iphone', use: devices['iPhone 15'] },
  ],
});
