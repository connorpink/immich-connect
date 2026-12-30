/** Uses the demo as a visitor would. Fails when a change to Connect needs one in demo/ too. */
import { readdirSync } from 'node:fs';
import { expect, test as base, type Page } from '@playwright/test';
import { choose, openChat } from '../../tests/e2e/helpers.ts';

/** The started demo. Fails the test on any error in the page or in its server. */
const test = base.extend<{ demo: Page }>({
  demo: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => {
      const text = `${message.text()} ${message.location().url}`;
      // Only Chrome on Android knows this setting. Iris has no picture.
      if (message.type() !== 'error' || text.includes('interactive-widget')) return;
      if (message.location().url.endsWith('/avatar')) return;
      problems.push(text);
    });
    await page.goto('');
    await expect(page.getByRole('heading', { name: 'Chats' })).toBeVisible({ timeout: 25_000 });
    await use(page);
    expect(problems).toEqual([]);
  },
});

const open = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Chats' }).getByRole('link', { name }).click();
const box = (page: Page) => page.getByRole('textbox', { name: 'Message', exact: true });

/** Every picture on the page is really there. */
const expectPictures = (page: Page, atLeast: number) =>
  expect
    .poll(() =>
      page.evaluate(() => {
        const inView = [...document.images].filter((image) => image.loading !== 'lazy');
        return inView.every((image) => image.naturalWidth > 0) ? inView.length : 0;
      }),
    )
    .toBeGreaterThanOrEqual(atLeast);

test('shows the chats and their photos', async ({ demo }) => {
  await expect(demo.getByRole('link', { name: 'Get Connect' })).toBeVisible();
  await open(demo, 'Theo');
  await expect(demo).toHaveURL(/\/immich-connect\/c\/[\w-]+$/);
  await expect(demo.getByText('This one goes on the wall').last()).toBeVisible();
  await expectPictures(demo, 5);
  await demo.getByRole('button', { name: 'Open photo' }).first().click();
  await expect(demo.getByRole('dialog', { name: 'Photo' })).toBeVisible();
});

test('answers a message', async ({ demo }) => {
  await open(demo, 'Theo');
  await box(demo).fill('What a view');
  await demo.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(demo.getByText('What a view').last()).toBeVisible();
  await expect(demo.getByText('Ha, tell me more!').last()).toBeVisible({ timeout: 10_000 });
});

test('sends an album', async ({ demo }) => {
  await open(demo, 'Grandpa');
  await demo.getByRole('button', { name: 'Add photos' }).click();
  const picker = demo.getByRole('dialog', { name: 'Choose photos' });
  await picker.getByRole('tab', { name: 'Albums' }).click();
  await picker.getByRole('button', { name: /^Add all of “Two weeks/ }).click();
  // Closes by itself.
  await expect(picker).toBeHidden();
  await demo.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(demo.getByRole('button', { name: 'Show all 6' })).toBeVisible();
  await expect(demo.getByRole('button', { name: /❤️ Grandpa/ })).toBeVisible({ timeout: 10_000 });
});

test('starts a chat, finds messages and logs out into a new start', async ({ demo }) => {
  await openChat(demo, 'Iris');
  await demo.goBack();
  await demo.getByRole('button', { name: 'Search all chats' }).click();
  const search = demo.getByRole('dialog');
  await search.getByRole('searchbox').fill('tomatoes');
  await expect(search.getByText(/I will bring/)).toBeVisible();
  await search.getByRole('button', { name: 'Close' }).click();

  await demo.getByRole('button', { name: 'Settings' }).click();
  const settings = demo.getByRole('dialog');
  await expect(settings.getByText('maya@example.com')).toBeVisible();
  await settings.getByRole('button', { name: /Log out/ }).click();
  await expect(demo.getByRole('heading', { name: 'Immich Connect demo' })).toBeVisible();
  await expect(demo.getByRole('link', { name: /Theo/ })).toBeVisible({ timeout: 25_000 });
  await expect(demo.getByRole('link', { name: /Iris/ })).toHaveCount(0);
});

test('reacts to a message', async ({ demo }) => {
  test.skip(test.info().project.name === 'iphone', 'Phones do this with a long press');
  await open(demo, 'Theo');
  const message = demo.getByRole('article').filter({ hasText: 'Did the camping photos' });
  await choose(message, 'Wow');
  await expect(message.getByRole('button', { name: /😮 You/ })).toBeVisible();
});

test('starts at an address inside the app', async ({ page }) => {
  await page.goto('c/00000000-0000-4000-8000-000000000000');
  await expect(page.getByRole('heading', { name: 'Chats' })).toBeVisible({ timeout: 25_000 });
});

test('lists the devices of the visitor', async ({ demo }) => {
  await demo.getByRole('button', { name: 'Settings' }).click();
  await demo.getByRole('button', { name: /Signed-in devices/ }).click();
  await expect(demo.getByText('Safari on iPhone').first()).toBeVisible();
});

// Safari 26 would run it twice, and the newer engine in these tests does not show that.
test('builds the worker as one file', () => {
  const scripts = readdirSync('demo-build/demo').filter((name) => name.endsWith('.js'));
  expect(scripts.sort()).toEqual(['boot.js', 'worker.js']);
});
