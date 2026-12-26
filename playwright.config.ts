import { defineConfig, devices } from '@playwright/test';

const phone = /(phone|finding|talking|retrying)\.test\.ts/;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 40_000,
  retries: 0,
  use: { baseURL: process.env.ORIGIN ?? 'http://localhost:13100', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', testIgnore: /phone\.test\.ts/ },
    // The full browser: the headless one refuses all notifications.
    {
      name: 'android',
      testMatch: phone,
      use: {
        ...devices['Pixel 7'],
        channel: 'chromium',
        // Notifications stay inside the browser. Otherwise it waits for the desktop to show them.
        launchOptions: { env: { ...process.env, DBUS_SESSION_BUS_ADDRESS: '/dev/null' } },
      },
    },
    // Safari's engine with the screen of an iPhone. Not Safari itself: see docs/testing.md.
    { name: 'iphone', testMatch: phone, use: devices['iPhone 15'] },
  ],
});
